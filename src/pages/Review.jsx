import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link } from "react-router-dom";
import ReviewPlayer from "../components/ReviewPlayer";
import { useReview } from "../components/useReview";
import { site } from "../config/site";
import { clock, nextToReview, progressLine, readReviewLink, reviewMessage, reviewVideos, videoStatus } from "../lib/review.mjs";

const Check = () => (
  <svg className="review-check" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Chevron = ({ back }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={back ? "M14.5 5.5L8 12l6.5 6.5" : "M9.5 5.5L16 12l-6.5 6.5"} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// The page a client opens from the link MOOWO Studio makes: a grid of their videos, each opening full size to
// watch, write notes at a moment, and approve.
export default function Review() {
  const [state] = useState(() => readReviewLink(window.location.search));
  const { info, status, retry, refresh, feedback, unsent, lost, refused, say, withdraw } = useReview(state);
  const [openID, setOpenID] = useState(null);
  const [toast, setToast] = useState(null);
  const videos = reviewVideos(info?.videos, feedback);
  const problem = status === "ready" || status === "loading" ? "" : reviewMessage(status) || reviewMessage("load");

  useEffect(() => {
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex";
    document.head.append(robots);
    return () => robots.remove();
  }, []);

  // The phone's Back button closes the video instead of leaving the page.
  const open = (id) => {
    window.history.pushState({ ...window.history.state, review: true }, "");
    setOpenID(id);
  };
  const close = useCallback(() => {
    if (window.history.state?.review) window.history.back();
    else setOpenID(null);
  }, []);
  useEffect(() => {
    const back = () => setOpenID(null);
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    if (status === "ready" || status === "loading") return;
    setOpenID(null);
    setToast(null); // it may be about something that didn't arrive
  }, [status]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  const approve = (video) => {
    const id = say({ videoID: video.id, kind: "approve" });
    setToast({ text: `Approved “${video.title}”`, undo: () => (withdraw([id]), setToast(null)) });
    const next = nextToReview(videos, video.id);
    if (next) setOpenID(next);
    else close();
  };
  const removeNote = (note) => {
    withdraw([note.id]);
    const { videoID, kind, atSec, text } = note;
    setToast({ text: "Note deleted", undo: () => (say({ videoID, kind, atSec, text }), setToast(null)) });
  };

  const current = videos.find((video) => video.id === openID);
  const messages = !problem && (
    <div className="review-toasts" aria-live="polite">
      {(unsent > 0 || refused > 0) && (
        <p className="review-toast is-warning">
          {refused > 0
            ? `That couldn’t be saved. Please email it to ${site.email}.`
            : `Not sent yet: ${unsent === 1 ? "1 change" : `${unsent} changes`}. We’ll keep trying.`}
        </p>
      )}
      {toast && (
        <p className="review-toast">
          <span>{toast.text}</span>
          <button type="button" onClick={toast.undo}>Undo</button>
        </p>
      )}
    </div>
  );

  return (
    <>
      <section className="page-intro section-shell review-intro">
        <p className="eyebrow">{info ? `Videos for ${info.clientName}` : "Your videos"}</p>
        <h1>Watch, note, approve.</h1>
        <p>
          Tap a video to watch it. If something should change, stop there and write a note. If it’s ready to go out, approve it.
        </p>
      </section>

      <section className="review-panel section-shell">
        {problem && (
          <div className="review-problem" role="alert">
            <p>{problem}</p>
            {lost && status !== "load" && <p>Your last change didn’t reach us before this link ended, so please make it again on the new one.</p>}
            {status === "load" && <button type="button" className="button button-dark" onClick={retry}>Try again</button>}
          </div>
        )}
        {status === "loading" && (
          <p className="review-loading" role="status">Loading your videos… The first time can take up to a minute.</p>
        )}
        {status === "ready" && (
          <>
            <p className="review-progress" aria-live="polite">{progressLine(videos)}</p>
            <ul className="review-grid">
              {videos.map((video) => (
                <li key={video.id}>
                  <button type="button" className="review-card" data-video={video.id} onClick={() => open(video.id)}>
                    <span className="review-poster">
                      <img src={video.posterURL} alt="" loading="lazy" />
                      <span className="review-length">{clock(video.durationSec)}</span>
                    </span>
                    <span className="review-card-title">{video.title}</span>
                    <span className={`review-status${video.approved ? " is-approved" : video.notes.length ? " has-notes" : ""}`}>
                      {video.approved && <Check />}
                      {videoStatus(video)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="review-fineprint">
          Only people with this link can see these videos{info && !problem ? `, until ${new Date(info.expiresAt).toLocaleDateString(undefined, { month: "long", day: "numeric" })}` : ""}.
          Nothing is posted from this page. Questions? Email <a href={`mailto:${site.email}`}>{site.email}</a>. See our{" "}
          <Link to="/privacy">privacy policy</Link>.
        </p>
      </section>

      {current
        ? createPortal(
            <Viewer
              video={current}
              videos={videos}
              onOpen={setOpenID}
              onClose={close}
              onApprove={() => approve(current)}
              onUnapprove={() => withdraw(current.approvals.map((a) => a.id))}
              onNote={(atSec, text) => say({ videoID: current.id, kind: "note", atSec, text })}
              onRemoveNote={removeNote}
              onFailed={refresh}
            >
              {messages}
            </Viewer>,
            document.body,
          )
        : messages}
    </>
  );
}

function Viewer({ video, videos, onOpen, onClose, onApprove, onUnapprove, onNote, onRemoveNote, onFailed, children }) {
  const dialog = useRef(null);
  const player = useRef(null);
  const field = useRef(null);
  const [time, setTime] = useState(0);
  // Unsent words stay with their video while moving between them.
  const [drafts, setDrafts] = useState({});
  const draft = drafts[video.id];
  const index = videos.findIndex((v) => v.id === video.id);

  useLayoutEffect(() => {
    // It grows out of the card that was tapped.
    const card = document.querySelector(`[data-video="${video.id}"]`)?.getBoundingClientRect();
    const box = dialog.current;
    if (card) box.style.transformOrigin = `${card.left + card.width / 2}px ${card.top + card.height / 2}px`;
    box.showModal();
    document.documentElement.classList.add("is-reviewing");
    return () => {
      document.documentElement.classList.remove("is-reviewing");
      box.close();
      // Back to the card of the video that was open last.
      document.querySelector(`[data-video="${shown.current}"]`)?.focus();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useRef(video.id);
  shown.current = video.id;

  const go = (id) => {
    setTime(0);
    onOpen(id);
  };
  useEffect(() => setTime(0), [video.id]);

  const write = () => {
    player.current?.pause();
    const atSec = Math.round((player.current?.currentTime ?? time) * 100) / 100;
    // Straight from the tap: an iPhone only opens its keyboard then.
    flushSync(() => setDrafts((all) => ({ ...all, [video.id]: { atSec, text: "" } })));
    field.current?.focus();
  };
  const drop = () => setDrafts(({ [video.id]: _, ...rest }) => rest);
  const save = () => {
    if (!draft?.text.trim()) return;
    onNote(draft.atSec, draft.text.trim());
    drop();
  };
  const seek = (seconds) => {
    if (player.current) player.current.currentTime = seconds;
    setTime(seconds);
  };

  return (
    <dialog
      ref={dialog}
      className="review-viewer"
      aria-label={video.title}
      data-native-scroll
      onCancel={(event) => {
        event.preventDefault();
        if (draft) drop();
        else onClose();
      }}
    >
      <header className="review-bar">
        <button type="button" className="review-round" onClick={onClose} aria-label="Back to all videos"><Chevron back /></button>
        <div className="review-bar-title">
          <h2>{video.title}</h2>
          <span>{index + 1} of {videos.length}</span>
        </div>
        <button type="button" className="review-round" disabled={index === 0} onClick={() => go(videos[index - 1].id)} aria-label="Previous video"><Chevron back /></button>
        <button type="button" className="review-round" disabled={index === videos.length - 1} onClick={() => go(videos[index + 1].id)} aria-label="Next video"><Chevron /></button>
      </header>

      <ReviewPlayer video={video} player={player} time={time} onTime={setTime} onFailed={onFailed} />

      <div className="review-side">
        <div className="review-notes">
          {draft ? (
            <form
              className="review-write"
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <label htmlFor="review-note">Note at {clock(draft.atSec)}</label>
              <textarea
                id="review-note"
                ref={field}
                rows={3}
                maxLength={2000}
                placeholder="What should change?"
                value={draft.text}
                onChange={(event) => setDrafts((all) => ({ ...all, [video.id]: { ...draft, text: event.target.value } }))}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save();
                }}
              />
              <div className="review-write-actions">
                <button type="button" className="review-quiet" onClick={drop}>Cancel</button>
                <button type="submit" className="review-primary" disabled={!draft.text.trim()}>Save note</button>
              </div>
            </form>
          ) : null}
          {video.notes.length > 0 && (
            <ul>
              {video.notes.map((note) => (
                <li key={note.id}>
                  <button type="button" className="review-note" onClick={() => seek(note.atSec ?? 0)}>
                    <span className="review-note-time">{note.atSec === null ? "Whole video" : clock(note.atSec)}</span>
                    <span>{note.text}</span>
                  </button>
                  <button type="button" className="review-quiet" onClick={() => onRemoveNote(note)} aria-label={`Delete the note “${note.text}”`}>Delete</button>
                </li>
              ))}
            </ul>
          )}
          {!draft && !video.notes.length && !video.approved && (
            <p className="review-hint">Stop the video where something should change, then add a note.</p>
          )}
        </div>

        {!draft && (
          <footer className="review-actions">
            {video.approved ? (
              <>
                <span className="review-approved"><Check /> Approved</span>
                <button type="button" className="review-secondary" onClick={onUnapprove}>Undo</button>
              </>
            ) : (
              <>
                <button type="button" className="review-secondary" onClick={write}>Add note at {clock(time)}</button>
                <button type="button" className="review-primary" onClick={onApprove}><Check /> Approve</button>
              </>
            )}
          </footer>
        )}
      </div>
      {children}
    </dialog>
  );
}
