/** Every name with one line about it, for an AI. The name of the file is the usual one: https://llmstxt.org */
import type { APIRoute } from 'astro';
import { everything } from '../../reference/core/door.ts';
import { API, jobOf, reference, whole } from '../../reference/site.ts';

export const GET: APIRoute = () => new Response(everything(reference().book, jobOf, (at) => whole(`${API}${at}.md`)), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
