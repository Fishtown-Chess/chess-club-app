import { shortDayLabel } from "../events/events";
import { trendPoints, trendRange, trendRatings, trendWords, type NightPoint } from "../profile/trend";

/**
 * Where the club rating has been, night by night: one dot per night at the
 * rating the player finished it on, joined by the design system's move line, red and dashed, the
 * only red on the card. The lowest and highest ratings at the side, the first and last nights'
 * days underneath, all in mono; the drawing has its words for a screen reader, which hears those
 * once and not the figures around it. With fewer than two nights there is no line, and a sentence
 * says when there will be.
 *
 * The drawing stretches to the card's width, so the line is drawn with a stroke that does not
 * stretch, and each dot is a line of no length with a round end, which stays a circle however the
 * drawing is stretched. No chart library, and nothing set in a style attribute.
 */
export function RatingTrend({ nights, name = null, now }: { nights: readonly NightPoint[]; name?: string | null; now: Date }) {
  const ratings = trendRatings(nights);
  const range = trendRange(nights);
  if (!ratings || !range) {
    return <p className="small muted">{name === null ? "The line starts after your second meetup." : "The line starts after their second meetup."}</p>;
  }
  const points = trendPoints(ratings);
  return (
    <figure className="trend">
      <div className="trend-plot">
        <svg className="rating-trend" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={trendWords(nights, name)!}>
          <polyline points={points.map(({ x, y }) => `${x},${y}`).join(" ")} />
          {points.map(({ x, y }, index) => (
            <line
              key={nights[index]!.night.id}
              className={index === 0 || index === points.length - 1 ? "rating-trend-end" : "rating-trend-dot"}
              x1={x}
              y1={y}
              x2={x}
              y2={y}
            />
          ))}
        </svg>
        <span className="trend-high" aria-hidden="true">
          {range.high}
        </span>
        <span className="trend-low" aria-hidden="true">
          {range.low}
        </span>
      </div>
      <p className="trend-days" aria-hidden="true">
        <span>{shortDayLabel(nights[0]!.night.startsAt, now)}</span>
        <span>{shortDayLabel(nights.at(-1)!.night.startsAt, now)}</span>
      </p>
    </figure>
  );
}
