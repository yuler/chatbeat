import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import {
  captureResponseTurnSnapshot,
  captureSubmissionBaseline,
  formatFlowMusicSessionTitle,
  injectTextIntoFlowMusicComposer,
  prepareFlowMusicComposer,
  readFlowMusicSessionTitle,
  renameFlowMusicSession,
  resolveSongCardSrcViaMutedPlay,
  scanFlowMusicAudioTracks,
  submitFlowMusicComposer,
  submitFlowMusicComposerAndVerify,
  waitForManualFlowMusicSubmission,
  waitForNewFlowMusicAudio,
} from "../src/lib/flowMusicAudio.ts";
import {
  checkFlowMusicSelectorsHealth,
  findFlowMusicEditor,
  hasVisibleStopButton,
} from "../src/lib/flowMusicSelectors.ts";

function makeDoc(html: string, url = "https://www.flowmusic.app/session?side=1"): Document {
  const win = new Window({ url });
  win.document.body.innerHTML = html;
  return win.document as unknown as Document;
}

describe("flowMusicAudio & selectors", () => {
  test("checkFlowMusicSelectorsHealth detects flowmusic.app composer and ignores body autosize ghost textarea", () => {
    const ghostOnlyDoc = makeDoc(`<textarea>x</textarea>`);
    expect(findFlowMusicEditor(ghostOnlyDoc)).toBeNull();

    const realDoc = makeDoc(`
      <main>
        <div class="rounded-prompt">
          <textarea aria-label="Chat message" placeholder="Message Producer"></textarea>
          <button type="button" aria-label="Send message" disabled></button>
        </div>
      </main>
      <textarea>x</textarea>
    `);
    const editor = findFlowMusicEditor<HTMLTextAreaElement>(realDoc);
    expect(editor).not.toBeNull();
    expect(editor?.getAttribute("aria-label")).toBe("Chat message");

    const health = checkFlowMusicSelectorsHealth(realDoc, "https://www.flowmusic.app/session?side=1");
    expect(health.ok).toBe(true);
    expect(health.isFlowMusicPage).toBe(true);
    expect(health.editorFound).toBe(true);
  });

  test("prepareFlowMusicComposer resets React _valueTracker and retries until Send button enables after hydration", async () => {
    const doc = makeDoc(`
      <main>
        <textarea aria-label="Chat message" placeholder="Message Producer"></textarea>
        <button type="button" aria-label="Send message" disabled></button>
      </main>
    `);

    const ta = doc.querySelector("textarea") as HTMLTextAreaElement & {
      _valueTracker?: { setValue: (v: string) => void; lastSet?: string };
    };
    const btn = doc.querySelector("button[aria-label='Send message']") as HTMLButtonElement;
    ta._valueTracker = {
      setValue(v: string) {
        this.lastSet = v;
      },
    };

    // Simulate Next.js hydration attaching the input listener 180ms after first inject
    setTimeout(() => {
      ta.addEventListener("input", () => {
        if (ta.value.trim().length > 0) {
          btn.disabled = false;
        }
      });
    }, 180);

    const prep = await prepareFlowMusicComposer(doc, "Style\n\nLyrics:\nHello Flow", {
      readyTimeoutMs: 2500,
      pollIntervalMs: 50,
    });
    expect(prep.ok).toBe(true);
    expect(prep.sendButtonReady).toBe(true);
    expect(btn.disabled).toBe(false);
    expect(ta._valueTracker.lastSet).toBe("");
  });

  test("prepareFlowMusicComposer busts hidden main-world React tracker (Isolated World) when hydration caches pre-filled value", async () => {
    const doc = makeDoc(`
      <main>
        <textarea aria-label="Chat message" placeholder="Message Producer"></textarea>
        <button type="button" aria-label="Send message" disabled></button>
      </main>
    `);

    const ta = doc.querySelector("textarea") as HTMLTextAreaElement;
    const btn = doc.querySelector("button[aria-label='Send message']") as HTMLButtonElement;

    // Simulate React hydrating 150ms AFTER first inject: React's main-world tracker is NOT exposed
    // on `ta` (Isolated World) and caches `ta.value` (already equal to the prompt text!), while
    // React state remains "". Only a transition to a different value ("" -> text) triggers onChange.
    setTimeout(() => {
      let hiddenMainWorldTracker = ta.value;
      ta.addEventListener("input", () => {
        if (ta.value === hiddenMainWorldTracker) return;
        hiddenMainWorldTracker = ta.value;
        btn.disabled = ta.value.trim().length === 0;
      });
    }, 150);

    const prep = await prepareFlowMusicComposer(doc, "Style\n\nLyrics:\nIsolated World Test", {
      readyTimeoutMs: 2500,
      pollIntervalMs: 50,
    });
    expect(prep.ok).toBe(true);
    expect(prep.sendButtonReady).toBe(true);
    expect(btn.disabled).toBe(false);
    expect(ta.value).toBe("Style\n\nLyrics:\nIsolated World Test");
  });

  test("submitFlowMusicComposerAndVerify retries click if first attempt is swallowed and verifies via cleared editor + user Copy message bubble", async () => {
    const doc = makeDoc(`
      <main>
        <div class="rounded-prompt">
          <textarea aria-label="Chat message" placeholder="Message Producer">First line prompt text here</textarea>
          <button type="button" aria-label="Send message"></button>
        </div>
      </main>
    `);

    const ta = doc.querySelector("textarea") as HTMLTextAreaElement;
    const btn = doc.querySelector("button[aria-label='Send message']") as HTMLButtonElement;
    let clicks = 0;
    btn.addEventListener("click", () => {
      clicks += 1;
      // Swallow 1st click, succeed on 2nd retry click
      if (clicks >= 2) {
        ta.value = "";
        const main = doc.querySelector("main")!;
        const userBubble = doc.createElement("div");
        userBubble.innerHTML = `<p>First line prompt text here</p><button aria-label="Copy message"></button>`;
        main.appendChild(userBubble);
      }
    });

    const res = await submitFlowMusicComposerAndVerify(doc, {
      verifyTimeoutMs: 1200,
      pollIntervalMs: 30,
      retryIntervalMs: 120,
      maxAttempts: 3,
    });
    expect(clicks).toBeGreaterThanOrEqual(2);
    expect(res.ok).toBe(true);
    expect(res.verified).toBe(true);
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

  test("submitFlowMusicComposerAndVerify fails fast when Send stays disabled or click has no effect", async () => {
    const disabledDoc = makeDoc(`
      <main>
        <textarea aria-label="Chat message" placeholder="Message Producer">Prompt text</textarea>
        <button type="button" aria-label="Send message" disabled></button>
      </main>
    `);
    const res1 = await submitFlowMusicComposerAndVerify(disabledDoc, {
      verifyTimeoutMs: 200,
      pollIntervalMs: 40,
    });
    expect(res1.ok).toBe(false);
    expect(res1.verified).toBe(false);

    // Enabled button that does nothing (does not clear textarea, change URL, or add turn)
    const noopDoc = makeDoc(`
      <main>
        <textarea aria-label="Chat message" placeholder="Message Producer">Prompt text</textarea>
        <button type="button" aria-label="Send message"></button>
      </main>
    `);
    const res2 = await submitFlowMusicComposerAndVerify(noopDoc, {
      verifyTimeoutMs: 250,
      pollIntervalMs: 40,
    });
    expect(res2.ok).toBe(false);
    expect(res2.verified).toBe(false);
  });

  test("submitFlowMusicComposerAndVerify succeeds when Send creates a new /session/<uuid> and clears composer", async () => {
    let currentUrl = "https://www.flowmusic.app/session?side=1";
    const doc = makeDoc(`
      <main>
        <textarea aria-label="Chat message" placeholder="Message Producer">Prompt text</textarea>
        <button type="button" aria-label="Send message"></button>
      </main>
    `, currentUrl);

    const ta = doc.querySelector("textarea") as HTMLTextAreaElement;
    const btn = doc.querySelector("button[aria-label='Send message']") as HTMLButtonElement;
    btn.addEventListener("click", () => {
      setTimeout(() => {
        ta.value = "";
        currentUrl = "https://www.flowmusic.app/session/ca71d9ef-a48f-4720-ada9-1c4fc57eee6c?side=1";
      }, 40);
    });

    const res = await submitFlowMusicComposerAndVerify(doc, {
      verifyTimeoutMs: 1000,
      pollIntervalMs: 30,
      getUrl: () => currentUrl,
    });
    expect(res.ok).toBe(true);
    expect(res.verified).toBe(true);
    expect(res.method).toBe("button");
  });

  test("waitForManualFlowMusicSubmission resumes once user manually sends", async () => {
    let currentUrl = "https://www.flowmusic.app/session?side=1";
    const doc = makeDoc(`
      <main>
        <textarea aria-label="Chat message" placeholder="Message Producer">Prompt text</textarea>
        <button type="button" aria-label="Send message"></button>
      </main>
    `, currentUrl);

    const baseline = captureSubmissionBaseline(doc, () => currentUrl);
    const waitPromise = waitForManualFlowMusicSubmission(doc, baseline, {
      timeoutMs: 2000,
      pollIntervalMs: 40,
      getUrl: () => currentUrl,
    });

    setTimeout(() => {
      currentUrl = "https://www.flowmusic.app/session/new-manual-session-id?side=1";
    }, 80);

    const res = await waitPromise;
    expect(res.ok).toBe(true);
  });

  test("never grabs global #player / bare body <audio> or sidepanel Cancel button", () => {
    const doc = makeDoc(`
      <main>
        <textarea aria-label="Chat message" placeholder="Message Producer"></textarea>
      </main>
      <div class="@container/sidepanel">
        <button type="button" aria-label="Cancel">Cancel</button>
        <div id="song-11111111-2222-3333-4444-555555555555">
          <button aria-label="Play Library Song">2:10</button>
        </div>
      </div>
      <div id="player">
        <button aria-label="Play 商业机密"></button>
        <audio src="https://media.flowmusic.app/clips/8c4471ce-3469-4f03-8ef9-7e1cabb4437e.m4a"></audio>
      </div>
      <audio src="https://media.flowmusic.app/clips/8c4471ce-3469-4f03-8ef9-7e1cabb4437e.m4a"></audio>
    `);

    expect(scanFlowMusicAudioTracks(doc)).toEqual([]);
    expect(hasVisibleStopButton(doc)).toBe(false);
  });

  test("scanFlowMusicAudioTracks extracts div#song-<uuid> cards from main and supports latestGroupOnly", () => {
    const doc = makeDoc(`
      <main>
        <div class="chat-history-part producer-part">
          <div class="render-group-clip">
            <div class="clip-list">
              <div id="song-aaaaaaaa-1111-2222-3333-444444444444">
                <button aria-label="Play 旧歌">1:40</button>
              </div>
            </div>
          </div>
        </div>
        <div class="chat-history-part producer-part">
          <div class="render-group-clip">
            <div class="clip-list">
              <div id="song-bb337068-1708-4799-b5b5-9b6f14b9065e">
                <button aria-label="Play 这周搞一下">1:59</button>
              </div>
              <div id="song-cc447068-1708-4799-b5b5-9b6f14b9065f">
                <button aria-label="Play 这周搞一下 (v2)">2:04</button>
              </div>
            </div>
          </div>
        </div>
      </main>
      <audio src="https://media.flowmusic.app/clips/8c4471ce-3469-4f03-8ef9-7e1cabb4437e.m4a"></audio>
    `);

    const latestTracks = scanFlowMusicAudioTracks(doc, { latestGroupOnly: true });
    expect(latestTracks.length).toBe(2);
    expect(latestTracks[0]).toMatchObject({
      key: "song:bb337068-1708-4799-b5b5-9b6f14b9065e",
      clipId: "bb337068-1708-4799-b5b5-9b6f14b9065e",
      src: "https://media.flowmusic.app/clips/bb337068-1708-4799-b5b5-9b6f14b9065e.m4a",
      filename: "bb337068-1708-4799-b5b5-9b6f14b9065e.m4a",
      mimeType: "audio/mp4",
      durationSec: 119,
      title: "这周搞一下",
    });
    expect(latestTracks[1].durationSec).toBe(124);

    const allTracks = scanFlowMusicAudioTracks(doc, { latestGroupOnly: false });
    expect(allTracks.length).toBe(3);
  });

  test("waitForNewFlowMusicAudio waits until new song cards finish generating and ignores global audio", async () => {
    const doc = makeDoc(`
      <main>
        <div class="chat-history-part producer-part">
          <div class="render-group-clip">
            <div class="clip-list">
              <div id="song-00000000-0000-0000-0000-000000000001">
                <button aria-label="Play Old Song">1:30</button>
              </div>
            </div>
          </div>
        </div>
      </main>
    `);

    const baselineTurn = captureResponseTurnSnapshot(doc);
    const baselineKeys = scanFlowMusicAudioTracks(doc).map((t) => t.key);

    const waitPromise = waitForNewFlowMusicAudio(doc, {
      baselineTurn,
      baselineKeys,
      baselineSongIds: baselineTurn.songIds,
      timeoutMs: 3000,
      settleMs: 60,
      getChatUrl: () => "https://www.flowmusic.app/session/new-id?side=1",
    });

    // Global player mounts previous song 20ms later — MUST be ignored
    setTimeout(() => {
      const globalAudio = doc.createElement("audio");
      globalAudio.setAttribute(
        "src",
        "https://media.flowmusic.app/clips/8c4471ce-3469-4f03-8ef9-7e1cabb4437e.m4a",
      );
      doc.body.appendChild(globalAudio);
    }, 20);

    // First, card mounts in generating state (disabled Play button)
    setTimeout(() => {
      const main = doc.querySelector("main")!;
      const group = doc.createElement("div");
      group.className = "render-group-clip";
      group.innerHTML = `
        <div class="clip-list">
          <div id="song-bb337068-1708-4799-b5b5-9b6f14b9065e">
            <button aria-label="Play 这周搞一下" disabled>Generating...</button>
          </div>
        </div>
      `;
      main.appendChild(group);
    }, 50);

    // Then card becomes ready and a 2nd clip joins the list before settle expires
    setTimeout(() => {
      const btn = doc.querySelector("#song-bb337068-1708-4799-b5b5-9b6f14b9065e button") as HTMLButtonElement;
      btn.disabled = false;
      btn.textContent = "1:59";
      const list = doc.querySelector("#song-bb337068-1708-4799-b5b5-9b6f14b9065e")!.parentElement!;
      const second = doc.createElement("div");
      second.id = "song-cc447068-1708-4799-b5b5-9b6f14b9065f";
      second.innerHTML = `<button aria-label="Play 这周搞一下 v2">2:01</button>`;
      list.appendChild(second);
    }, 100);

    const res = await waitPromise;
    expect(res.ok).toBe(true);
    expect(res.tracks.length).toBe(2);
    expect(res.tracks.map((t) => t.clipId)).toEqual([
      "bb337068-1708-4799-b5b5-9b6f14b9065e",
      "cc447068-1708-4799-b5b5-9b6f14b9065f",
    ]);
  });

  test("scanFlowMusicAudioTracks still finds <audio> and media.flowmusic.app links in generic main markup", () => {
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

  test("resolveSongCardSrcViaMutedPlay mutes global audio, clicks Play, returns new src, and restores mute state", async () => {
    const doc = makeDoc(`
      <main>
        <div id="song-bb337068-1708-4799-b5b5-9b6f14b9065e">
          <button aria-label="Play 这周搞一下">1:59</button>
        </div>
      </main>
      <audio src="https://media.flowmusic.app/clips/8c4471ce-3469-4f03-8ef9-7e1cabb4437e.m4a"></audio>
    `);
    const audio = doc.querySelector("audio") as HTMLAudioElement;
    audio.muted = false;
    let paused = false;
    audio.pause = () => {
      paused = true;
    };

    const playBtn = doc.querySelector("#song-bb337068-1708-4799-b5b5-9b6f14b9065e button") as HTMLButtonElement;
    playBtn.addEventListener("click", () => {
      expect(audio.muted).toBe(true);
      audio.setAttribute(
        "src",
        "https://media.flowmusic.app/clips/bb337068-1708-4799-b5b5-9b6f14b9065e.mp3?token=abc",
      );
    });

    const resolved = await resolveSongCardSrcViaMutedPlay(
      doc,
      "bb337068-1708-4799-b5b5-9b6f14b9065e",
      { timeoutMs: 1000 },
    );
    expect(resolved).toBe(
      "https://media.flowmusic.app/clips/bb337068-1708-4799-b5b5-9b6f14b9065e.mp3?token=abc",
    );
    expect(paused).toBe(true);
    expect(audio.muted).toBe(false);
  });

  test("formatFlowMusicSessionTitle builds concise episode + style title", () => {
    expect(formatFlowMusicSessionTitle("这周搞一下？", "喜剧说唱")).toBe("这周搞一下？ · 喜剧说唱");
    expect(formatFlowMusicSessionTitle("这周搞一下？", "")).toBe("这周搞一下？");
    expect(formatFlowMusicSessionTitle("  这周   搞一下？ ", "  极简重拍 ")).toBe(
      "这周 搞一下？ · 极简重拍",
    );
  });

  test("renameFlowMusicSession opens Radix menu, fills Chat name dialog, clicks Save, and verifies update", async () => {
    const doc = makeDoc(`
      <main>
        <header>
          <button type="button" aria-label="Mandarin Comedy Rap options" aria-haspopup="menu">
            <span>Producer · Mandarin Comedy Rap</span>
            <svg data-side-chat-chevron="true"></svg>
          </button>
        </header>
      </main>
    `);

    const trigger = doc.querySelector("button[aria-haspopup='menu']") as HTMLButtonElement;
    expect(readFlowMusicSessionTitle(doc)).toBe("Mandarin Comedy Rap");

    let savedTitle = "";
    let menuOpened = false;
    trigger.addEventListener("pointerdown", () => {
      if (menuOpened) return;
      menuOpened = true;
      const menu = doc.createElement("div");
      menu.setAttribute("role", "menu");
      menu.innerHTML = `
        <div role="menuitem">Rename</div>
        <div role="menuitem">Delete</div>
      `;
      doc.body.appendChild(menu);

      const renameItem = menu.querySelector("[role='menuitem']") as HTMLElement;
      renameItem.addEventListener("click", () => {
        menu.remove();
        const dialog = doc.createElement("div");
        dialog.setAttribute("role", "dialog");
        dialog.innerHTML = `
          <input aria-label="Chat name" value="Mandarin Comedy Rap" />
          <button type="button">Cancel</button>
          <button type="submit">Save</button>
        `;
        doc.body.appendChild(dialog);

        const input = dialog.querySelector("input") as HTMLInputElement;
        let reactState = input.value;
        let tracker = input.value;
        input.addEventListener("input", () => {
          if (input.value === tracker) return;
          tracker = input.value;
          reactState = input.value;
        });

        const saveBtn = dialog.querySelector("button[type='submit']") as HTMLButtonElement;
        saveBtn.addEventListener("click", () => {
          savedTitle = reactState;
          trigger.setAttribute("aria-label", `${savedTitle} options`);
          dialog.remove();
        });
      });
    });

    const res = await renameFlowMusicSession(doc, "这周搞一下？ · 喜剧说唱", {
      timeoutMs: 2000,
      pollIntervalMs: 20,
    });
    expect(res).toEqual({ ok: true, title: "这周搞一下？ · 喜剧说唱" });
    expect(savedTitle).toBe("这周搞一下？ · 喜剧说唱");
    expect(readFlowMusicSessionTitle(doc)).toBe("这周搞一下？ · 喜剧说唱");
  });

  test("renameFlowMusicSession skips idempotently when title already matches and cleans up dialog on timeout", async () => {
    const alreadyNamedDoc = makeDoc(`
      <main>
        <header>
          <button type="button" aria-label="这周搞一下？ · 喜剧说唱 options" aria-haspopup="menu">
            <svg data-side-chat-chevron="true"></svg>
          </button>
        </header>
      </main>
    `);
    let triggerClicked = false;
    alreadyNamedDoc.querySelector("button")?.addEventListener("pointerdown", () => {
      triggerClicked = true;
    });
    const skipped = await renameFlowMusicSession(alreadyNamedDoc, "这周搞一下？ · 喜剧说唱");
    expect(skipped).toEqual({ ok: true, skipped: true, title: "这周搞一下？ · 喜剧说唱" });
    expect(triggerClicked).toBe(false);

    // Timeout case: dialog stays stuck open -> Cancel is clicked cleanly
    const stuckDoc = makeDoc(`
      <main>
        <header>
          <button type="button" aria-label="Mandarin Comedy Rap options" aria-haspopup="menu">
            <svg data-side-chat-chevron="true"></svg>
          </button>
        </header>
      </main>
    `);
    let cancelClicked = false;
    const trigger = stuckDoc.querySelector("button") as HTMLButtonElement;
    trigger.addEventListener("pointerdown", () => {
      if (stuckDoc.querySelector("[role='menu']")) return;
      const menu = stuckDoc.createElement("div");
      menu.setAttribute("role", "menu");
      menu.innerHTML = `<div role="menuitem">Rename</div>`;
      stuckDoc.body.appendChild(menu);
      menu.querySelector("[role='menuitem']")?.addEventListener("click", () => {
        menu.remove();
        const dialog = stuckDoc.createElement("div");
        dialog.setAttribute("role", "dialog");
        dialog.innerHTML = `
          <input aria-label="Chat name" value="Mandarin Comedy Rap" />
          <button type="button">Cancel</button>
          <button type="submit">Save</button>
        `;
        stuckDoc.body.appendChild(dialog);
        dialog.querySelector("button[type='button']")?.addEventListener("click", () => {
          cancelClicked = true;
          dialog.remove();
        });
      });
    });

    const failed = await renameFlowMusicSession(stuckDoc, "这周搞一下？ · 喜剧说唱", {
      timeoutMs: 350,
      pollIntervalMs: 25,
    });
    expect(failed.ok).toBe(false);
    expect(cancelClicked).toBe(true);
    expect(stuckDoc.querySelector("[role='dialog']")).toBeNull();
  });
});
