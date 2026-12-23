// Both the author and the operator review exactly the same ordered changes.
// Keep editable strings as text and leave currency formatting to the client.
export function priceChanges(before, after, money) {
  const prior = new Map(before.items.map(item => [item.id, item]));
  const next = new Map(after.items.map(item => [item.id, item]));
  const label = item => item.name + ' · ' + money(item.price);
  const added = [], removed = [];
  for (const [id, item] of prior) {
    if (!next.has(id) || label(next.get(id)) !== label(item)) removed.push(label(item));
  }
  for (const [id, item] of next) {
    if (!prior.has(id) || label(prior.get(id)) !== label(item)) added.push(label(item));
  }
  const slots = (ids, items) => ids.map((id, i) => (i + 1) + '. ' + label(items.get(id)));
  return [
    { favourites: slots(before.favourites, prior), items: removed },
    { favourites: slots(after.favourites, next), items: added }
  ];
}
