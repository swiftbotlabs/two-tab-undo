import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { Page } from './Page';

const root = document.getElementById('root');
if (!root) throw new Error('no #root in the page');
createRoot(root).render(<StrictMode><Page /></StrictMode>);
