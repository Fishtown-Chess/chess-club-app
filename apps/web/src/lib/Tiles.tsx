// A person's two or three numbers as tiles: a small word over a figure in the
// serif, side by side, in place of a sentence that had to be read to find them. A description list,
// so a screen reader says "Place: 23 of 40".
import type { ReactNode } from "react";

export interface Tile {
  /** The small word over the figure: "Place". */
  name: string;
  /** The figure, as the eye reads it: "23". */
  figure: ReactNode;
  /** After the figure, small: "/40". */
  of?: ReactNode;
  /** What a screen reader says in place of the figure and what follows it: "23rd of 40". */
  said?: string;
}

export function Tiles({ tiles, label }: { tiles: readonly Tile[]; label?: string }) {
  return (
    <dl className="tiles" {...(label ? { "aria-label": label } : {})}>
      {tiles.map((tile) => (
        <div className="tile" key={tile.name}>
          <dt>{tile.name}</dt>
          <dd>
            <span aria-hidden={tile.said ? true : undefined}>
              <span className="tile-figure">{tile.figure}</span>
              {tile.of && <span className="tile-of"> {tile.of}</span>}
            </span>
            {tile.said && <span className="visually-hidden">{tile.said}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
