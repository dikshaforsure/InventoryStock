// H4: the item chosen on the count sheet. Without one, the editor keeps the H1-H3 default item.
const requested = new URLSearchParams(location.search).get('item');
export const selectedItem = requested && requested.length <= 128 ? requested : null;
export const withSelection = (path: string) => selectedItem ? `${path}?itemId=${encodeURIComponent(selectedItem)}` : path;
export const sheetLink = (countId: string) => '/#/counts/' + encodeURIComponent(countId);
