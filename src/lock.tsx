import { createContext, useContext } from 'react';

/** Lets screens lock the app (hand the device back to employees) or keep the manager unlocked. */
export const LockCtx = createContext<{ lock: () => void; unlock: () => void }>({ lock: () => {}, unlock: () => {} });
export const useLock = () => useContext(LockCtx);
