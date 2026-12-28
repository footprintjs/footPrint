/** The logos of all features, in one file that every page shares. */
import { file } from '../signs/icons.ts';
export const GET = () => new Response(file(), { headers: { 'content-type': 'image/svg+xml' } });
