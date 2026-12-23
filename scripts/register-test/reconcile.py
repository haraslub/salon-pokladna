"""Independent check of synthetic orders, queue, EET bodies, Czech CSV and actual XLSX bytes."""
import base64
import csv
import io
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, date
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo

PRAGUE = ZoneInfo("Europe/Prague")
REGISTER = "SAL-001122334455"
METHOD = {"cash": "Hotově", "qr": "QR"}
KIND = {"sale": "Prodej", "corrected": "Opravený prodej", "reverse": "Storno", "refund": "Vrácení"}


def when(ms):
    return datetime.fromtimestamp(ms // 1000, PRAGUE)


def cents(value):
    # Reject a string in a numeric Excel column, extra decimals and rounding.
    assert isinstance(value, Decimal) and value * 100 == int(value * 100), value
    return int(value * 100)


def settled(amount, method):
    if method == "qr":
        return amount
    return int((Decimal(amount) / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)) * 100


def calculate(orders):
    remaining = {}
    returned = Counter()
    for number, row in enumerate(orders, 1):
        parent = row.get("parent")
        if parent:
            assert parent < number and orders[parent - 1]["method"] == row["method"]
        if row["kind"] in ("sale", "corrected"):
            if parent:
                assert sum(remaining.pop(parent)) == 0
            values = [(item["unit"] - item["off"]) * item["qty"] for item in row["lines"]]
            assert min(values) > 0
            remaining[number] = values
            raw = sum(values)
            row["net"] = settled(raw, row["method"])
            assert row["net"] > 0
        else:
            left = remaining[parent]
            amounts = row.get("amounts", left)
            assert all(0 <= returned <= balance for returned, balance in zip(amounts, left, strict=True))
            remaining[parent] = [balance - returned for balance, returned in zip(left, amounts)]
            raw = -sum(amounts)
            before = settled(returned[parent], row["method"])
            returned[parent] += sum(amounts)
            row["net"] = before - settled(returned[parent], row["method"])
            assert row["net"] < 0
        row["rounding"] = row["net"] - raw
        row["day"] = when(row["at"]).date().isoformat()
        row["id"] = number
    assert sum(o["net"] for o in orders) == sum(
        orders[n - 1]["net"] - settled(returned[n], orders[n - 1]["method"]) for n in remaining)
    return {str(n): dict(left=left, remaining=orders[n - 1]["net"] - settled(returned[n], orders[n - 1]["method"]))
            for n, left in remaining.items()}


def check_register(data):
    orders = data["orders"]
    counts = Counter()
    seen = set()
    assert len(data["transmissions"]) == len(data["attempts"])
    for body, attempt in zip(data["transmissions"], data["attempts"], strict=True):
        root = ET.fromstring(body)
        header, sale = root
        ns = "{http://fs.gov.cz/eet/schema/v4}"
        assert [root.tag, header.tag, sale.tag] == [ns + "Trzba", ns + "Hlavicka", ns + "Data"]
        assert set(header.attrib) == {"uuid_zpravy", "dat_odesl", "prvni_zaslani", "overeni"}
        assert not len(sale) and not len(header)
        number = int(sale.get("porad_cis"))
        row = orders[number - 1]
        assert header.get("prvni_zaslani") == ("false" if counts[number] else "true")
        assert header.get("overeni") == "false"
        key = header.attrib["uuid_zpravy"]
        assert key not in seen
        # The simulator loses the first reply for each 29th receipt.
        # Match the actual outgoing attempt, including the independent
        # send time. A retry preserves dat_trzby, not dat_odesl.
        first = not counts[number]
        outcome = "retry" if first and number % 29 == 0 else "accepted"
        assert attempt["id"] == key and attempt["register"] == REGISTER
        assert attempt["sequence"] == number and attempt["status"] == outcome, number
        assert attempt["sent"] >= row["at"]
        assert header.get("dat_odesl") == when(attempt["sent"]).isoformat(), number
        if outcome == "accepted":
            row["confirmed"] = attempt["sent"]
        seen.add(key)
        counts[number] += 1
        assert sale.attrib == dict(eic_popl="CZ00000000", id_jednotky="12", id_pokl=REGISTER,
                                   porad_cis=str(row["id"]), dat_trzby=when(row["at"]).isoformat(),
                                   celk_trzba=f'{Decimal(row["net"]) / 100:.2f}'), number
    qr = {}
    daily = defaultdict(Counter)
    assert len(orders) == len(data["ledger"])
    for row, record in zip(orders, data["ledger"], strict=True):
        number = row["id"]
        assert counts[number] == 1 + (number % 29 == 0), number
        assert record == dict(sequence=number, kind=row["kind"], at=row["at"], cents=row["net"],
                              parent=row.get("parent"), attempts=counts[number]), number
        daily[row["day"]][row["method"]] += row["net"]
        if row["method"] == "qr" and row["kind"] == "sale":
            qr[str(number)] = f'SPD*1.0*ACC:CZ3699990000190000000123*AM:{Decimal(row["net"]) / 100:.2f}*CC:CZK'
    assert qr == data["qr"]
    assert data["daily"] == {day: dict(net=sum(v.values()), methods=dict(v)) for day, v in daily.items()}


def label(order, result):
    if result == "none":
        return "Peníze nepřišly" if order["net"] > 0 else "Peníze neodešly"
    if order["method"] == "cash":
        return "Nesledováno"
    if order["net"] > 0:
        return "Přijetí ověřeno ručně" if result == "matched" else "Přijetí neověřeno"
    return "Vrácení ověřeno ručně" if result == "matched" else "Vrácení neověřeno"


def check_payment(values, order, excel):
    number = order["id"]
    when_paid = when(order["at"])
    assert values[0] == "EET" and len(values) == 21
    if excel:
        assert values[1] == (when_paid.date() - date(1899, 12, 30)).days
        assert values[3] == number and values[5] == order.get("parent")
        assert cents(values[7]) == cents(values[8]) == order["net"], number
        assert cents(values[20]) == order["rounding"]
    else:
        assert values[1] == when_paid.strftime("%d.%m.%Y")
        assert values[3] == str(number) and values[5] == str(order.get("parent", ""))
        expected = f'{Decimal(order["net"]) / 100:.2f}'.replace(".", ",")
        assert values[7] == values[8] == expected, number
        assert values[20] == f'{Decimal(order["rounding"]) / 100:.2f}'.replace(".", ",")
    assert values[2] == when_paid.strftime("%H:%M:%S")
    assert values[4] == KIND[order["kind"]] and values[6] == METHOD[order["method"]]
    assert values[9] == "Uloženo" and values[10] == label(order, order.get("check"))
    assert values[12] == "EET potvrzeno"
    assert values[13] == values[14] and int(datetime.fromisoformat(values[14].replace("Z", "+00:00")).timestamp() * 1000) == order["at"]
    assert values[15] == REGISTER and values[16] == f"00000000-0000-4000-8000-{number:012d}-00"
    assert int(datetime.fromisoformat(values[17].replace("Z", "+00:00")).timestamp() * 1000) == order["confirmed"]


def check_csv(text, orders):
    assert text.startswith("\ufeff") and "CZ369999" not in text
    rows = csv.reader(io.StringIO(text[1:]), delimiter=";", strict=True)
    header = next(rows)
    assert len(header) == 21 and header[8] == "Započteno Kč" and header[12] == "Stav EET"
    assert header[20] == "Zaokrouhlení Kč"
    for row, order in zip(rows, orders, strict=True):
        check_payment(row, order, False)


def worksheet(archive, strings, number, width):
    # Decode the output independently of the JavaScript workbook writer.
    with archive.open(f"xl/worksheets/sheet{number}.xml") as sheet:
        for _, row in ET.iterparse(sheet):
            if not row.tag.endswith("}row"):
                continue
            values = [None] * width
            for cell in row:
                index = ord(cell.get("r")[0]) - ord("A")
                assert cell.find("{*}f") is None
                raw = cell.findtext("{*}v")
                if raw:
                    values[index] = strings[int(raw)] if cell.get("t") == "s" else Decimal(raw)
            row.clear()
            yield values


def check_workbook(data):
    orders = data["orders"]
    totals = defaultdict(Counter)
    for row in orders:
        for key in ["Celkem", METHOD[row["method"]], row["day"]]:
            t = totals[key]
            t["count"] += 1
            t["net"] += row["net"]
            t[row["kind"]] += row["net"]
            t["waiting"] += row["method"] == "qr" and row.get("check", "pending") == "pending"

    def check_totals(values, key):
        t = totals.pop(key)
        assert values[0] == t["count"] and values[5] == t["waiting"]
        assert [cents(v) for v in values[1:5]] == [t["sale"] + t["corrected"], t["refund"], t["reverse"], t["net"]], key

    with zipfile.ZipFile(io.BytesIO(base64.b64decode(data["xlsx"]))) as archive:
        strings = ["".join(el.itertext()) for el in ET.fromstring(archive.read("xl/sharedStrings.xml"))]
        assert not any("CZ369999" in s for s in strings)
        summary = list(worksheet(archive, strings, 1, 7))
        for row in summary[3:6]:
            check_totals(row[1:], row[0])
        days = worksheet(archive, strings, 4, 8)
        next(days)
        for row in days:
            key = date.fromordinal(date(1899, 12, 30).toordinal() + int(row[1])).isoformat()
            check_totals(row[2:], key)
        assert not totals
        payments = worksheet(archive, strings, 2, 21)
        next(payments)
        for row, order in zip(payments, orders, strict=True):
            check_payment(row, order, True)
        items = worksheet(archive, strings, 3, 11)
        next(items)
        actual = Counter()
        expected = Counter()
        for order in orders:
            for item in order.get("lines", []):
                expected[order["id"], item["name"], item["qty"], item["unit"] - item["off"], item["off"] * item["qty"]] += 1
        net = Counter()
        adjustments = {}
        for row in items:
            number = int(row[2])
            order = orders[number - 1]
            amount = cents(row[9])
            assert amount == cents(row[10])
            net[number] += amount
            if row[5] == "Úprava":
                assert number not in adjustments and row[4] == "Zaokrouhlení hotovosti"
                adjustments[number] = amount
                continue
            assert abs(amount) == row[6] * cents(row[7]) and (order["net"] > 0) == (amount > 0)
            if amount > 0:
                actual[number, row[4], row[6], cents(row[7]), cents(row[8])] += 1
        assert adjustments == {o["id"]: o["rounding"] for o in orders if o["rounding"]}
        assert actual == expected
        assert dict(net) == {o["id"]: o["net"] for o in orders}
        history = worksheet(archive, strings, 5, 6)
        next(history)
        for row, check in zip(history, data["checks"], strict=True):
            assert row[1] == check["id"]
            assert row[4] == label(orders[check["id"] - 1], check["result"])
            assert row[3] == when(check["at"]).strftime("%H:%M:%S")


def main():
    if not __debug__:
        raise RuntimeError("Run reconciliation with Python assertions enabled")
    if sys.argv[1:] not in ([], ["--transactions"]):
        raise ValueError("Unknown reconciliation mode")
    data = json.load(sys.stdin)
    orders = data["orders"]
    balances = calculate(orders)
    for check in data["checks"]:
        orders[check["id"] - 1]["check"] = check["result"]
    check_register(data)
    check_csv(data["csv"], orders)
    if sys.argv[1:]:
        assert balances == data["balances"]
        totals = Counter()
        for order in orders:
            totals[order["kind"]] += order["net"]
        waiting = sum(row["method"] == "qr" and row.get("check", "pending") == "pending" for row in orders)
        assert data["totals"] == dict(count=len(orders), sales=totals["sale"] + totals["corrected"],
                                      reverse=totals["reverse"], refund=totals["refund"], net=sum(totals.values()),
                                      waiting=waiting)
        print(json.dumps(dict(sales=sum(o["kind"] == "sale" for o in orders), receipts=len(orders),
                              refunds=sum(o["kind"] == "refund" for o in orders),
                              corrections=sum(o["kind"] == "corrected" for o in orders),
                              qr=len(data["qr"]), retries=len(data["transmissions"]) - len(orders),
                              net=sum(totals.values()))))
        return
    check_csv(data["year"], (o for o in orders if o["day"].startswith("2027-")))
    check_workbook(data)
    # Negative control. A one-haléř error in one real CSV cell must trip the check.
    def add_one(match):
        whole, fraction = divmod(int(match[1]) * 100 + int(match[2]) + 1, 100)
        return f";{whole},{fraction:02d};"
    changed = re.sub(r";(\d+),(\d\d);", add_one, data["csv"], count=1)
    assert changed != data["csv"]
    try:
        check_csv(changed, orders)
    except AssertionError:
        pass
    else:
        raise AssertionError("Undetected discrepancy")
    print(json.dumps(dict(receipts=len(orders), kinds=Counter(o["kind"] for o in orders),
                          checks=len(data["checks"]), qr=len(data["qr"]), days=len(data["daily"]),
                          rounded=sum(bool(o["rounding"]) for o in orders),
                          retries=len(data["transmissions"]) - len(orders), net=sum(o["net"] for o in orders))))


if __name__ == "__main__":
    main()
