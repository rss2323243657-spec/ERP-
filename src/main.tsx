import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Filter out non-fatal SheetJS streaming ZIP data descriptor warnings
const origConsoleError = console.error;
const origConsoleWarn = console.warn;

const isBenignZipWarning = (msg: any): boolean => {
  if (typeof msg === 'string') {
    return (
      msg.includes('Bad uncompressed size') ||
      msg.includes('Bad compressed size') ||
      msg.includes('Bad CRC32 checksum')
    );
  }
  return false;
};

console.error = (...args: any[]) => {
  if (isBenignZipWarning(args[0])) return;
  origConsoleError.apply(console, args);
};

console.warn = (...args: any[]) => {
  if (isBenignZipWarning(args[0])) return;
  origConsoleWarn.apply(console, args);
};

createRoot(document.getElementById('root')!).render(<App />);
