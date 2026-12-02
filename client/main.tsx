import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { preview } from './preview';
import './style.css';

type Item = {
  id: string;
  stocktake: string;
  shelf: string;
  item: string;
  expected_quantity: number;
  frozen_pack_size: number;
  official_quantity: number | null;
};

function App() {
  const [item, setItem] = useState<Item>();
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch('/api/item')
      .then(response => {
        if (!response.ok) throw new Error('Item unavailable');
        return response.json();
      })
      .then(setItem, () => setError(true));
  }, []);

  if (error) return <main role="alert">Could not load the count sheet.</main>;
  if (!item) return <main role="status">Loading count sheet…</main>;
  return <Editor item={item} />;
}

function Editor({ item }: { item: Item }) {
  const [cartons, setCartons] = useState('');
  const [loose, setLoose] = useState('');

  return (
    <main>
      <h1>{item.stocktake}</h1>
      <p>{item.shelf}</p>
      <section aria-labelledby="item">
        <h2 id="item">{item.item}</h2>
        <p>Expected quantity {item.expected_quantity} · {item.frozen_pack_size} units per carton</p>
        <div className="operands">
          <label>Cartons<input inputMode="numeric" value={cartons} onChange={event => setCartons(event.target.value)} /></label>
          <label>Loose units<input inputMode="numeric" value={loose} onChange={event => setLoose(event.target.value)} /></label>
        </div>
        <dl>
          <div><dt>Preview</dt><dd><output aria-label="Preview">{preview('cartons', cartons, loose, item.frozen_pack_size)}</output></dd></div>
          <div><dt>Official quantity</dt><dd aria-label="Official quantity">{item.official_quantity}</dd></div>
        </dl>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
