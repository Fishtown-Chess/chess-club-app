import { useMemo, type MouseEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { BLOG_NAME, BLOG_PATH, FROM_THE_BLOG, NO_POSTS, postDay, postPath, type BlogStore, type Post, type PostSummary } from "../blog/blog";
import { LinkRow } from "../lib/LinkRow";
import { useAnswer } from "../lib/useAnswer";
import { useLoaded } from "../lib/useLoaded";
import { Waiting } from "../lib/Waiting";
import { ClubPages } from "../terms/ClubPages";

const NONE: () => Promise<PostSummary[]> = () => Promise.resolve([]);
const NO_POST: () => Promise<Post | null> = () => Promise.resolve(null);
const NO_SUMMARIES: PostSummary[] = [];

/** One post as a row of a list: its title, then its day and its one line. */
function PostRow({ post }: { post: PostSummary }) {
  return <LinkRow to={postPath(post.slug)} name={post.title} detail={`${postDay(post.date)}. ${post.summary}`} />;
}

/**
 * The blog: the club's posts, newest first. Readable signed in or out, like
 * "Who we are". With no store, or no post yet, it says so and stays a page.
 */
export function Blog({ blog }: { blog: BlogStore | null }) {
  const read = useMemo(() => (blog ? () => blog.list() : NONE), [blog]);
  const loaded = useLoaded(read, "the posts");
  return (
    <article className="privacy">
      <h1>{BLOG_NAME}</h1>
      <p>Announcements and notes from the club.</p>
      {loaded.name !== "ready" ? (
        <Waiting loaded={loaded} what="the posts" />
      ) : loaded.value.length === 0 ? (
        <p className="muted">{NO_POSTS}</p>
      ) : (
        <ul className="past-nights" aria-label="Posts">
          {loaded.value.map((post) => (
            <PostRow key={post.slug} post={post} />
          ))}
        </ul>
      )}
      <ClubPages />
    </article>
  );
}

/** An address on this site that is a page of the app, not a file: "/how-it-works", not "/post-images/room.jpg". */
const A_PAGE = /^\/(?!\/)[^.]*$/;

/**
 * A post's words. The HTML was made from the post's Markdown when the site was built, from a file
 * in the repository that a person reviewed, and the build refuses HTML typed into a post and any
 * link that could run something (apps/web/scripts/posts.ts), so it is put on the page as it is.
 * A link to another page of the app is followed inside the app, as every other link here is.
 */
function PostWords({ html }: { html: string }) {
  const navigate = useNavigate();
  const follow = (event: MouseEvent<HTMLDivElement>) => {
    // A new tab or a new window is the reader's choice, and the browser's to make.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = (event.target as Element).closest("a")?.getAttribute("href");
    if (!href || !A_PAGE.test(href)) return;
    event.preventDefault();
    void navigate(href);
  };
  return <div className="post-words" onClick={follow} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** One post: its title, the day it went up, its words, and the way back to the list. */
export function BlogPost({ blog }: { blog: BlogStore | null }) {
  const { slug = "" } = useParams();
  const read = useMemo(() => (blog ? () => blog.post(slug) : NO_POST), [blog, slug]);
  const loaded = useLoaded(read, "the post");
  if (loaded.name !== "ready") return <Waiting loaded={loaded} what="the post" />;
  const post = loaded.value;
  if (!post) {
    return (
      <section className="tonight">
        <h1>Not here</h1>
        <p className="muted">That post doesn&apos;t exist.</p>
        <p>
          <Link to={BLOG_PATH}>All posts</Link>
        </p>
      </section>
    );
  }
  return (
    <article className="privacy post">
      <h1>{post.title}</h1>
      <p className="label">
        <time dateTime={post.date}>{postDay(post.date)}</time>
      </p>
      <PostWords html={post.html} />
      <p>
        <Link to={BLOG_PATH}>All posts</Link>
      </p>
      <ClubPages />
    </article>
  );
}

/**
 * The newest post as one row, for the public homepage. It is a side answer: the homepage
 * never waits for it, and with no post, or no answer, there is no row and no heading.
 */
export function NewestPost({ blog }: { blog: BlogStore | null }) {
  const ask = useMemo(() => (blog ? () => blog.list() : null), [blog]);
  const newest = useAnswer(ask, NO_SUMMARIES, "Could not load the newest post")[0];
  if (!newest) return null;
  return (
    <section className="landing-section" aria-labelledby="landing-blog">
      <h2 className="label" id="landing-blog">
        {FROM_THE_BLOG}
      </h2>
      <ul className="past-nights">
        <PostRow post={newest} />
      </ul>
    </section>
  );
}
