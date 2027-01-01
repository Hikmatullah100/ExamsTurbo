// Likes, views and comments under a blog article.
// Tables: blog_likes, blog_views, blog_comments. Totals come from the blog_engagement function.
import { supabaseClient as sb } from "./supabase.js";

const MAX_COMMENT = 1000;
const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

function displayName(user) {
  const name =
    user.user_metadata?.full_name ||
    user.user_metadata?.display_name ||
    user.email?.split("@")[0];
  return String(name || "").trim().slice(0, 60) || "Reader";
}

// One view per article per browser tab, so a refresh does not count again.
function isNewView(postId) {
  try {
    const key = `examsturbo_blog_view_${postId}`;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "1");
  } catch {
    /* storage unavailable: count the view */
  }
  return true;
}

export async function mountEngagement(root, post) {
  const totals = (addView) =>
    sb.rpc("blog_engagement", { p_post_id: post.id, p_add_view: addView });

  const [{ data: stats, error }, { data: auth }] = await Promise.all([
    totals(isNewView(post.id)),
    sb.auth.getSession(),
  ]);
  if (error || !stats) {
    console.warn("Blog engagement is unavailable:", error);
    return;
  }
  let user = auth.session?.user || null;
  let { likes, liked } = stats;
  const loginUrl = `/login/?next=${encodeURIComponent(`blog/${encodeURIComponent(post.slug)}`)}`;

  const box = document.createElement("section");
  box.className = "blogx-engage";
  box.setAttribute("aria-label", "Article feedback");
  box.innerHTML = `
    <div class="blogx-engage-bar">
      <button class="blogx-react blogx-react-like" type="button" data-like>
        <span class="blogx-react-icon"><i class="fa-regular fa-heart" aria-hidden="true"></i></span>
        <span class="blogx-react-text" data-like-text></span>
      </button>
      <div class="blogx-react blogx-react-view">
        <span class="blogx-react-icon"><i class="fa-solid fa-eye" aria-hidden="true"></i></span>
        <span class="blogx-react-text" data-views></span>
      </div>
      <a class="blogx-react blogx-react-comment" href="#blogComments">
        <span class="blogx-react-icon"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i></span>
        <span class="blogx-react-text" data-count></span>
      </a>
    </div>
    <p class="blogx-engage-note" data-like-note role="status"></p>
    <h2 id="blogComments">Comments</h2>
    <div data-form></div>
    <p class="blogx-engage-note" data-note role="status"></p>
    <div data-list></div>`;
  root.append(box);
  const el = (name) => box.querySelector(`[data-${name}]`);
  const plural = (n, word) => `${Number(n).toLocaleString("en-US")} ${word}${Number(n) === 1 ? "" : "s"}`;

  // Bold number, then its word; reads as "12 Likes".
  function showTotal(name, n, word) {
    const [number, label] = plural(n, word).split(" ");
    const strong = document.createElement("strong");
    strong.textContent = number;
    const small = document.createElement("small");
    small.textContent = label;
    el(name).replaceChildren(strong, " ", small);
  }

  function renderLike() {
    el("like").classList.toggle("liked", liked);
    el("like").setAttribute("aria-pressed", String(liked));
    el("like").querySelector("i").className = `${liked ? "fa-solid" : "fa-regular"} fa-heart`;
    showTotal("like-text", likes, "Like");
  }

  function renderForm() {
    if (!user) {
      el("form").innerHTML = `<p class="blogx-engage-login"><a class="btn btn-orange btn-sm">Log in</a> to like this article or write a comment.</p>`;
      el("form").querySelector("a").href = loginUrl;
      return;
    }
    el("form").innerHTML = `
      <form class="reply-form">
        <label class="visually-hidden" for="blogCommentBody">Your comment</label>
        <textarea id="blogCommentBody" rows="3" minlength="2" maxlength="${MAX_COMMENT}" required placeholder="Write a comment..."></textarea>
        <button class="btn btn-orange btn-sm" type="submit">Comment</button>
      </form>`;
  }

  async function loadComments() {
    const { data, error: loadError } = await sb
      .from("blog_comments")
      .select("id,author_name,body,is_approved,created_at")
      .eq("post_id", post.id)
      .order("created_at", { ascending: false })
      .limit(200);
    if (loadError) {
      console.error("Comments load failed:", loadError);
      el("count").textContent = "Comments";
      el("list").textContent = "Comments could not be loaded right now.";
      return;
    }
    showTotal("count", data.filter((c) => c.is_approved).length, "Comment");
    if (!data.length) {
      const empty = document.createElement("p");
      empty.className = "blogx-engage-note";
      empty.textContent = "No comments yet. Be the first to comment.";
      return el("list").replaceChildren(empty);
    }
    el("list").replaceChildren(
      ...data.map((comment) => {
        const item = document.createElement("article");
        item.className = "reply-item";
        const name = document.createElement("strong");
        name.textContent = comment.author_name;
        const date = document.createElement("small");
        date.textContent = fmtDate(comment.created_at);
        const body = document.createElement("p");
        body.textContent = comment.body;
        item.append(name, date);
        if (!comment.is_approved) {
          const badge = document.createElement("small");
          badge.className = "blogx-pending";
          badge.textContent = "Waiting for approval";
          item.append(badge);
        }
        item.append(body);
        return item;
      }),
    );
  }

  el("like").addEventListener("click", async () => {
    if (!user) return window.location.assign(loginUrl);
    const button = el("like");
    button.disabled = true;
    el("like-note").textContent = "";
    try {
      const table = sb.from("blog_likes");
      const { error: likeError } = liked
        ? await table.delete().eq("post_id", post.id).eq("user_id", user.id)
        : await table.insert({ post_id: post.id });
      // 23505: already liked from another tab
      if (likeError && likeError.code !== "23505") throw likeError;
      const fresh = await totals(false);
      if (fresh.error || !fresh.data) throw fresh.error || new Error("No totals");
      ({ likes, liked } = fresh.data);
      renderLike();
    } catch (likeError) {
      console.error("Like failed:", likeError);
      el("like-note").textContent = "Could not update your like. Please try again.";
    } finally {
      button.disabled = false;
    }
  });

  el("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const field = form.querySelector("textarea");
    const body = field.value.trim();
    if (body.length < 2) {
      el("note").textContent = "Please write a comment first.";
      return;
    }
    const button = form.querySelector("button");
    button.disabled = true;
    el("note").textContent = "Sending...";
    const { error: sendError } = await sb
      .from("blog_comments")
      .insert({ post_id: post.id, author_name: displayName(user), body });
    button.disabled = false;
    if (sendError) {
      console.error("Comment failed:", sendError);
      el("note").textContent = "Could not send your comment. Please try again.";
      return;
    }
    field.value = "";
    el("note").textContent = "Thank you! Your comment will appear after approval.";
    await loadComments();
  });

  // Logging in or out in the navbar or another tab updates this section.
  sb.auth.onAuthStateChange((_event, session) => {
    const next = session?.user || null;
    if ((next?.id || null) === (user?.id || null)) return;
    user = next;
    setTimeout(async () => {
      renderForm();
      const fresh = await totals(false);
      if (fresh.data) ({ likes, liked } = fresh.data);
      renderLike();
      loadComments();
    }, 0);
  });

  showTotal("views", stats.views, "View");
  renderLike();
  renderForm();
  await loadComments();
}
