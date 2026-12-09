import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useStore } from './store/store';
import './styles.css';

// dev-only handle for debugging in the browser console
if (import.meta.env.DEV) (window as unknown as { __pf: unknown }).__pf = { useStore };

createRoot(document.getElementById('root')!).render(<App />);
