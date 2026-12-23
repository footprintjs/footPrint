/** The page of a name as plain text, for an AI or any other reader without a browser. */
import type { APIRoute, GetStaticPaths } from 'astro';
import { pages } from '../../reference/pages.ts';

export const getStaticPaths: GetStaticPaths = () => pages().filter(({ text }) => text).map(({ id, text }) => ({ params: { page: id.replace(/^api\//, '') }, props: { text } }));
export const GET: APIRoute = ({ props }) => new Response(props.text, { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
