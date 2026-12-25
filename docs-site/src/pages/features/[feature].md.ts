/** The page of a feature as plain text, for an AI or any other reader without a browser. */
import type { APIRoute, GetStaticPaths } from 'astro';
import { FEATURES, type Feature } from '../../by-feature/list.ts';
import { plainText } from '../../by-feature/plain.ts';

export const getStaticPaths = (() => FEATURES.map((feature) => ({ params: { feature: feature.slug }, props: { feature } }))) satisfies GetStaticPaths;
export const GET: APIRoute<{ feature: Feature }> = async ({ props }) => new Response(await plainText(props.feature), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
