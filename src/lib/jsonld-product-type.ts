/**
 * O Google não herda Product a partir de Car ou Motorcycle.
 * Sem os dois tipos no mesmo nó, a ficha fica de fora de produto e de
 * merchant listing, mesmo com Offer, preço e imagem corretos.
 *
 * @see https://developers.google.com/search/docs/appearance/structured-data/product-snippet
 * @see https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
 */
export function searchEligibleVehicleType(type: unknown): unknown {
  const names = Array.isArray(type)
    ? type.filter((item): item is string => typeof item === "string")
    : typeof type === "string"
      ? [type]
      : [];
  const vehicle = names.find((name) => name === "Car" || name === "Motorcycle");
  if (!vehicle || names.includes("Product")) return type;
  return ["Product", ...names];
}

function withVehicleItemType(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const item = value as Record<string, unknown>;
  const nextType = searchEligibleVehicleType(item["@type"]);
  if (nextType === item["@type"]) return value;
  return { ...item, "@type": nextType };
}

/** Ajusta só o nó do veículo e o item aninhado da ItemList. Não mexe na loja. */
export function withSearchProductTypes<T>(data: T): T {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  const record = data as Record<string, unknown>;
  const nextType = searchEligibleVehicleType(record["@type"]);
  let itemListElement = record.itemListElement;
  if (record["@type"] === "ItemList" && Array.isArray(itemListElement)) {
    itemListElement = itemListElement.map((element) => {
      if (!element || typeof element !== "object" || Array.isArray(element)) return element;
      const node = element as Record<string, unknown>;
      const item = withVehicleItemType(node.item);
      if (item === node.item) return element;
      return { ...node, item };
    });
  }
  if (nextType === record["@type"] && itemListElement === record.itemListElement) return data;
  return { ...record, "@type": nextType, itemListElement } as T;
}
