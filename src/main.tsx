import { createRoot } from 'react-dom/client';
import { SessionApp } from './SessionApp';
import { ControlTooltipLayer } from './ControlTooltip';
import { trackKeyboardFocus } from './keyboardFocus';

import './style.css';
import './account.css';

const releaseFocusListeners = trackKeyboardFocus(window);
import.meta.hot?.dispose(releaseFocusListeners);
createRoot(document.getElementById('root')!).render(<><SessionApp /><ControlTooltipLayer /></>);

if(import.meta.env.PROD && 'serviceWorker' in navigator)window.addEventListener('load',()=>{void navigator.serviceWorker.register('/sw.js').catch(()=>{});});
