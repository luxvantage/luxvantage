import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Lab } from './Lab';
import '../ui/styles.css';
import './lab.css';

createRoot(document.getElementById('root')!).render(<StrictMode><Lab /></StrictMode>);
