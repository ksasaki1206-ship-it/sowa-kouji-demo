export const propertyNameKey = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

export function matchingProperties(properties, query) {
  const key = propertyNameKey(query);
  return properties.filter(item => item.active && propertyNameKey(item.name).includes(key))
    .sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric:true }));
}
