// App version, read from package.json at build time (bump it there on every change).
import { version } from '../package.json';

export const APP_VERSION: string = version;
