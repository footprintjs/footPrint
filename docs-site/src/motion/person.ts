/** Who stands in a picture: a person with an arm that can be raised, and the small helper of the film. Both are drawn at the place [0, 0]. */

/** The owner of the film, and two more people. */
export const OWNER = { shirt: '#ffb81f', hair: '#2a1a14', skin: '#c98a5e' } as const;
export const SECOND = { shirt: '#8df0ba', hair: '#6b3a1c', skin: '#f0b98d' } as const;
export const CUSTOMER = { shirt: '#ff7f50', hair: '#3a1d14', skin: '#8d5637' } as const;

export function person({ shirt, hair, skin, arm = '' }: { shirt: string; hair: string; skin: string; arm?: string }): string {
  return '<ellipse rx="13" ry="6.5" fill="#000" fill-opacity=".3"/>'
    + '<path d="M-5.5 -1V-14M5 1V-13" stroke="#7f90cf" stroke-width="6.5" stroke-linecap="round"/>'
    + `<path d="M-10 -14Q-10.5 -33 -5 -34.5H5Q10.5 -33 10 -14Q0 -9.5 -10 -14Z" fill="${shirt}"/>`
    + `<path d="M-9 -31L-12.5 -18" stroke="${shirt}" stroke-width="5.5" stroke-linecap="round"/>`
    + `<g transform="translate(9 -31)"><g ${arm}><path d="M0 0L3.5 12" stroke="${shirt}" stroke-width="5.5" stroke-linecap="round"/><circle cx="4.2" cy="15" r="2.9" fill="${skin}"/></g></g>`
    + `<rect x="-2.5" y="-38" width="5" height="5" fill="${skin}"/><circle cy="-43" r="7.6" fill="${skin}"/>`
    + `<path d="M-8 -42.5Q-9 -52 0 -52Q9.5 -52 8 -43Q6 -47.5 0 -47.5Q-5 -47.5 -8 -42.5Z" fill="${hair}"/>`;
}

/** The AI: it floats above its place. */
export const helper = (): string => '<path d="M1 -17Q2 -23 5 -25" fill="none" stroke="#f7f1df" stroke-width="1.8"/><circle cx="5.6" cy="-26" r="3" fill="#ffc83a"/>'
  + '<rect x="-20" y="-6" width="7" height="11" rx="3" fill="#8ea6ff"/><rect x="13" y="-6" width="7" height="11" rx="3" fill="#8ea6ff"/>'
  + '<ellipse rx="17" ry="14.5" cy="-2" fill="#f7f1df"/><rect x="-12" y="-9" width="24" height="14" rx="6.5" fill="#10193f"/>'
  + '<rect x="-7" y="-5.5" width="4" height="7" rx="2" fill="#6fc3ff"/><rect x="3" y="-5.5" width="4" height="7" rx="2" fill="#6fc3ff"/>';
