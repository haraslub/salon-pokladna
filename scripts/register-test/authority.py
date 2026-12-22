"""Disposable, unrelated identities for the local service double. Pipes only."""
import base64
import datetime as dt
import json
import sys
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID as Name, ObjectIdentifier as Oid

now = dt.datetime.fromtimestamp(int(sys.argv[1]) / 1000, tz=dt.timezone.utc)
hour = dt.timedelta(hours=1)
renewal = sys.argv[2:] == ["renewal"]
country = (Name.COUNTRY_NAME, "CZ")
authorities = {}
out = {}

def binary(data):
    return base64.b64encode(data).decode("ascii")

def issue(name, cn, issuer=None, ca=False, fields=(), policy=None, expired=False):
    key = rsa.generate_private_key(65537, 2048)
    subject = x509.Name([x509.NameAttribute(oid, value)
                         for oid, value in [(Name.COMMON_NAME, cn), country, *fields]])
    parent, signing = authorities[issuer] if issuer else (None, key)
    cert = (x509.CertificateBuilder().subject_name(subject)
            .issuer_name(parent.subject if issuer else subject)
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - 48 * hour)
            .not_valid_after(now + (-1 if expired else 24 * (
                730 if ca else 18 if renewal and name == "cash" else 366)) * hour)
            .add_extension(x509.BasicConstraints(ca=ca, path_length=None), True)
            .add_extension(x509.KeyUsage(not ca, not ca, False, False, False,
                                         ca, ca, False, False), True))
    if policy:
        cert = cert.add_extension(x509.CertificatePolicies(
            [x509.PolicyInformation(Oid(policy), None)]), False)
    cert = cert.sign(signing, hashes.SHA256())
    authorities[name] = cert, key
    out[name] = binary(cert.public_bytes(ser.Encoding.DER))
    if not ca:
        out[name + "Key"] = binary(key.private_bytes(
            ser.Encoding.DER, ser.PrivateFormat.PKCS8, ser.NoEncryption()))

for purpose in ("cash", "reply"):
    root = purpose + "Root"
    issue(root, root + " LOCAL ONLY", ca=True)
    issue(purpose + "Issuer", purpose + " LOCAL ONLY", root, ca=True)

eic = "CZ00000000"
cash_policy = "1.2.203.19122063.10.1.102.1.1"
issue("cash", eic, "cashIssuer", policy=cash_policy)
issue("renewed", eic, "cashIssuer", policy=cash_policy)
issue("expired", eic, "cashIssuer", policy=cash_policy, expired=True)
issue("wrong", eic, "cashIssuer", policy="1.2.3.4")
fields = [(Name.SERIAL_NUMBER, "ICA - 1275857"), (Oid("2.5.4.97"), "NTRCZ-72080043"),
          (Name.ORGANIZATION_NAME, "Generální finanční ředitelství")]
reply_policy = "1.3.6.1.4.1.23624.10.1.71.1.1"
issue("reply", "Spolecne technicke zarizeni spravce dane EET",
      "replyIssuer", fields=fields, policy=reply_policy)
issue("other", "Other LOCAL signer", "replyIssuer", fields=fields, policy=reply_policy)
register, key = authorities["cash"]
out["p12"] = binary(pkcs12.serialize_key_and_certificates(
    b"LOCAL ONLY", key, register, None, ser.BestAvailableEncryption(b"fixture")))

if renewal:
    # Exercise the legacy PFX container returned by the certificate service.
    cert, key = authorities["renewed"]
    password = b"Test9aB1"
    container = (ser.PrivateFormat.PKCS12.encryption_builder().kdf_rounds(2000)
                 .key_cert_algorithm(pkcs12.PBES.PBESv1SHA1And3KeyTripleDESCBC)
                 .hmac_hash(hashes.SHA1()).build(password))
    out["replacement"] = {
        "pkcs12": binary(pkcs12.serialize_key_and_certificates(
            b"LOCAL ONLY", key, cert, [authorities[name][0] for name in
                                     ("cashIssuer", "cashRoot")], container)),
        "password": password.decode("ascii"),
        "certificate": {
            "sn": str(cert.serial_number), "state": "VALID",
            "validFrom": (now - 48 * hour).replace(microsecond=0).isoformat(" "),
            "validTo": (now + 24 * 366 * hour).replace(microsecond=0).isoformat()
        }
    }

def crl(name, revoked=None, stale=False):
    cert, key = authorities[name]
    builder = (x509.CertificateRevocationListBuilder().issuer_name(cert.subject)
               .last_update(now - 2*hour).next_update(now + (-1 if stale else 2)*hour)
               .add_extension(x509.CRLNumber(1), False))
    if revoked:
        serial = authorities[revoked][0].serial_number
        builder = builder.add_revoked_certificate(
            x509.RevokedCertificateBuilder().serial_number(serial)
            .revocation_date(now - hour).build())
    signed = builder.sign(key, hashes.SHA256())
    return binary(signed.public_bytes(ser.Encoding.DER))

for name in ("cashRoot", "cashIssuer", "replyRoot", "replyIssuer"):
    out[name + "List"] = crl(name)
out["stale"] = crl("cashIssuer", stale=True)
out["cashRevoked"] = crl("cashIssuer", "cash")
out["renewedRevoked"] = crl("cashIssuer", "renewed")
out["replyRevoked"] = crl("replyIssuer", "reply")
print(json.dumps(out))
