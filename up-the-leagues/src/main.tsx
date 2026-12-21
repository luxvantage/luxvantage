import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import '@fontsource-variable/archivo/wdth.css';
import './ui/styles.css';
import './ui/screens/career.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// dev only: lets test scripts reach the game state
if (import.meta.env.DEV) void import('./ui/store').then((m) => { (window as unknown as { __store: unknown }).__store = m.store; });
