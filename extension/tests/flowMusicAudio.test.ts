import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import {
  captureResponseTurnSnapshot,
  injectTextIntoFlowMusicComposer,
  scanFlowMusicAudioTracks,
  submitFlowMusicComposer,
  waitForNewFlowMusicAudio,
} from "../src/lib/flowMusicAudio.ts";
import { checkFlowMusicSelectorsHealth } from "../src/lib/flowMusicSelectors.ts";

function makeDoc(html: string): Document {
  const win = new Window({ url: "https://www.flowmusic.app/chat/123" });
  win.document.body.innerHTML = html;
  return win.document as unknown as Document;
}

describe("flowMusicAudio & selectors", () => {
  test("checkFlowMusicSelectorsHealth detects flowmusic.app composer and textarea", () => {
    const doc = makeDoc(`
      <form>
        <textarea placeholder="Describe your song..."></textarea>
        <button type="submit">Send</button>
      </form>
    `);
    const health = checkFlowMusicSelectorsHealth(doc, "https://www.flowmusic.app/");
    expect(health.ok).toBe(true);
    expect(health.isFlowMusicPage).toBe(true);
    expect(health.editorFound).toBe(true);
  });

  test("injectTextIntoFlowMusicComposer updates textarea and submitFlowMusicComposer clicks submit", () => {
    const doc = makeDoc(`
      <form>
        <textarea placeholder="Describe your song..."></textarea>
        <button type="submit" aria-label="Send">Send</button>
      </form>
    `);
    let clicked = false;
    const btn = doc.querySelector("button[type='submit']") as HTMLElement;
    btn.addEventListener("click", () => {
      clicked = true;
    });

    const injectRes = injectTextIntoFlowMusicComposer(doc, "Style\n\nLyrics:\nHello Flow");
    expect(injectRes.ok).toBe(true);
    expect((doc.querySelector("textarea") as HTMLTextAreaElement).value).toContain("Lyrics:");

    const submitRes = submitFlowMusicComposer(doc);
    expect(submitRes.ok).toBe(true);
    expect(clicked).toBe(true);
  });

  test("scanFlowMusicAudioTracks finds <audio> and media.flowmusic.app links and deduplicates", () => {
    const doc = makeDoc(`
      <nav><audio src="https://media.flowmusic.app/preview.mp3"></audio></nav>
      <main>
        <article data-message-id="m1">
          <h3>Track A</h3>
          <audio src="https://media.flowmusic.app/song-a.mp3"></audio>
          <a href="https://media.flowmusic.app/song-b.wav" download="song-b.wav">Download WAV</a>
          <audio src="https://media.flowmusic.app/song-a.mp3"></audio>
        </article>
      </main>
    `);

    const tracks = scanFlowMusicAudioTracks(doc);
    expect(tracks.length).toBe(2);
    expect(tracks[0].src).toBe("https://media.flowmusic.app/song-a.mp3");
    expect(tracks[1].src).toBe("https://media.flowmusic.app/song-b.wav");
    expect(tracks[1].mimeType).toBe("audio/wav");
  });

  test("waitForNewFlowMusicAudio resolves after new audio appears and stop button disappears", async () => {
    const doc = makeDoc(`
      <article data-message-id="m1">
        <audio src="https://media.flowmusic.app/old.mp3"></audio>
      </article>
      <button data-testid="stop-button" aria-label="Stop"></button>
    `);

    const baselineTurn = captureResponseTurnSnapshot(doc);
    const baselineKeys = scanFlowMusicAudioTracks(doc).map((t) => t.key);

    const waitPromise = waitForNewFlowMusicAudio(doc, {
      baselineTurn,
      baselineKeys,
      timeoutMs: 3000,
      settleMs: 50,
      getChatUrl: () => "https://www.flowmusic.app/chat/new-session",
    });

    setTimeout(() => {
      const turn = doc.createElement("article");
      turn.setAttribute("data-message-id", "m2");
      turn.innerHTML = `<audio src="https://media.flowmusic.app/new-1.mp3"></audio><audio src="https://media.flowmusic.app/new-2.mp3"></audio>`;
      doc.body.appendChild(turn);
      doc.querySelector("button[data-testid='stop-button']")?.remove();
    }, 40);

    const res = await waitPromise;
    expect(res.ok).toBe(true);
    expect(res.tracks.length).toBe(2);
    expect(res.chatUrl).toBe("https://www.flowmusic.app/chat/new-session");
  });
});
