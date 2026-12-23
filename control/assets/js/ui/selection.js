// Keep selections outside the visible page intact.
export function selectKeys(selection, keys, checked) {
  for (const key of keys) {
    if (checked) selection.add(key);
    else selection.delete(key);
  }
}
