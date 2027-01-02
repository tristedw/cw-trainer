/** Which letters of a copy and of the real thing line up, allowing for ones left out or added. */
export function lineUp(got: string, want: string): { got: boolean[]; want: boolean[] } {
  const longest = Array.from({ length: got.length + 1 }, () => new Array<number>(want.length + 1).fill(0));
  for (let i = got.length - 1; i >= 0; i--) {
    for (let j = want.length - 1; j >= 0; j--) longest[i][j] = got[i] === want[j] ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1]);
  }
  const out = { got: [...got].map(() => false), want: [...want].map(() => false) };
  let i = 0;
  let j = 0;
  while (i < got.length && j < want.length) {
    if (got[i] === want[j]) out.got[i++] = out.want[j++] = true;
    else if (longest[i + 1][j] >= longest[i][j + 1]) i++;
    else j++;
  }
  return out;
}
