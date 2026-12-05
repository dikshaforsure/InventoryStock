// The InventoryStocks mark: a stock box on a pine tile with a "counted" tick. Kept inline so it also shows offline.
export const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#1C3A33"/><path d="M31 10 50 20 31 30 12 20Z" fill="#E9A23B"/><path d="M12 20 31 30v23L12 43Z" fill="#D7B07A"/><path d="M50 20 31 30v23l19-10Z" fill="#B5502C"/><path d="m21.5 15 19 10v6.5" fill="none" stroke="#FFF7E8" stroke-opacity=".6" stroke-width="3" stroke-linejoin="round"/><circle cx="48" cy="48" r="11" fill="#FFF7E8"/><path d="m43 48 3.5 3.5 6.5-7" fill="none" stroke="#2F6B5A" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const AppIcon = ({ size = 32 }: { size?: number }) =>
  <img className="app-icon" src={'data:image/svg+xml,' + encodeURIComponent(iconSvg)} width={size} height={size} alt="" />;
