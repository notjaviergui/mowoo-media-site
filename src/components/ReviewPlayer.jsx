import React, { useEffect, useRef, useState } from "react";
import { clock } from "../lib/review.mjs";

// The video with its own controls: a timeline with the client's notes on it, dragged directly.
export default function ReviewPlayer({ video, player, time, onTime, onFailed }) {
  const track = useRef(null);
  const drag = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const length = video.durationSec || 1;

  // A new address for the same video (the old one ran out): carry on from the same moment.
  const place = useRef(0);
  useEffect(() => {
    place.current = time;
  }, [time]);
  useEffect(() => {
    setPlaying(false);
  }, [video.id]);

  // The time label follows every frame while it plays, not the browser's four updates a second.
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      if (player.current && !drag.current) onTime(player.current.currentTime);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, onTime, player]);

  const seek = (seconds) => {
    const to = Math.max(0, Math.min(length, seconds));
    if (player.current) player.current.currentTime = to;
    onTime(to);
  };
  const toggle = () => {
    const v = player.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const down = (event) => {
    const box = track.current.getBoundingClientRect();
    const x = box.left + (time / length) * box.width;
    // Grabbed by the playhead: keep the finger where it took hold. Anywhere else: go there.
    const offset = Math.abs(event.clientX - x) < 22 ? event.clientX - x : 0;
    drag.current = { box, offset, resume: playing };
    track.current.setPointerCapture(event.pointerId);
    player.current?.pause();
    move(event);
  };
  const move = (event) => {
    if (!drag.current) return;
    const { box, offset } = drag.current;
    seek(((event.clientX - offset - box.left) / box.width) * length);
  };
  const up = () => {
    if (drag.current?.resume) player.current?.play().catch(() => {});
    drag.current = null;
  };
  const keys = (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[event.key];
    if (step) seek(time + step);
    else if (event.key === "Home") seek(0);
    else if (event.key === "End") seek(length);
    else return;
    event.preventDefault();
  };

  const at = `${Math.min(100, (time / length) * 100)}%`;
  return (
    <div className="review-player">
      <div className="review-stage">
        <video
          key={video.id}
          ref={player}
          src={video.videoURL}
          poster={video.posterURL}
          style={{ aspectRatio: `${video.width} / ${video.height}` }}
          playsInline
          preload="metadata"
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onWaiting={() => setWaiting(true)}
          onPlaying={() => setWaiting(false)}
          onCanPlay={() => setWaiting(false)}
          onLoadedMetadata={(event) => {
            if (place.current > 0.1) event.currentTarget.currentTime = place.current;
          }}
          onEnded={() => onTime(length)}
          onError={onFailed}
        />
        {!playing && (
          <button type="button" className="review-big-play" onClick={toggle} aria-label={`Play ${video.title}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6L19 12z" fill="currentColor" /></svg>
          </button>
        )}
        {playing && waiting && <span className="review-buffering" role="status">Loading…</span>}
      </div>
      <div className="review-controls">
        <button type="button" className="review-play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={playing ? "M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" : "M8 5.2v13.6L19 12z"} fill="currentColor" />
          </svg>
        </button>
        <span className="review-time">{clock(time)} / {clock(length)}</span>
        <div
          ref={track}
          className="review-track"
          role="slider"
          tabIndex={0}
          aria-label="Position in the video"
          aria-valuemin={0}
          aria-valuemax={Math.round(length)}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${clock(time)} of ${clock(length)}`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onKeyDown={keys}
        >
          <span className="review-track-line" />
          <span className="review-track-done" style={{ width: at }} />
          {video.notes.filter((n) => n.atSec !== null).map((n) => (
            <span key={n.id} className="review-pin" style={{ left: `${(n.atSec / length) * 100}%` }} />
          ))}
          <span className="review-playhead" style={{ left: at }} />
        </div>
      </div>
    </div>
  );
}
