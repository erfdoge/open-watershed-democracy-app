// STANDIN: only in the version that runs on this computer. The build leaves it out of every other version.
import { nonce } from './api';
export function robot(_el: HTMLElement, action: string) { return { async get() { return `STANDIN.${action}.${location.hostname}.${nonce()}`; }, remove() {} }; }
