import '@fontsource/orbitron/500.css';
import '@fontsource/orbitron/600.css';
import '@fontsource/orbitron/700.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import {createRoot} from 'react-dom/client';
import { ensureAndroidBridgeGlobals } from './game/adManager.ts';
import App from './App.tsx';
import './index.css';

ensureAndroidBridgeGlobals();

createRoot(document.getElementById('root')!).render(<App />);
