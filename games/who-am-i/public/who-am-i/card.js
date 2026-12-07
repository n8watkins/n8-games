// The result card a player can share at the end of a match: a 1200x630 PNG painted on their own
// phone (the live game's paintResultCard, its look and layout). It shows the two players' names
// and scores, who won, the category and how many rounds were played: never a name either was
// dealt. Nothing is uploaded and no link is made: the picture goes to the phone's own share sheet,
// or is saved as a file where a browser cannot share files.

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
/** The party's own address, written on the card (the page may be served from anywhere in a test). */
export const SITE = "partygames.n8builds.dev";

const FONT = '"WA Nunito", "Nunito", "Segoe UI", system-ui, sans-serif';
const INK = "#1d1a2e";
const CREAM = "#fff8ef";
const BRAND = "#4c35b5";
const CORAL = "#ff6b4a";
const AMBER = "#f5b52e";

function fit(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = [...text];
  while (chars.length > 1 && ctx.measureText(`${chars.join("")}…`).width > maxWidth) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/**
 * "Ann wins!" or "It's a tie!" for `players` ([{ name, score }]).
 */
export function headline(players) {
  const top = Math.max(...players.map((p) => p.score));
  const won = players.filter((p) => p.score === top);
  return won.length !== 1 ? "It's a tie!" : `${won[0].name} wins!`;
}

/**
 * Paints the card. `result`: { players: [{ name, score }] in seat order, pack (its name), rounds }.
 * Returns { blob, url } (a PNG and an object URL for its preview; the caller revokes it).
 */
export async function paintResultCard(result) {
  try {
    await Promise.all(["900 88px", "800 44px", "700 30px"].map((f) => document.fonts?.load(`${f} "WA Nunito"`).catch(() => [])));
  } catch {
    // The fallback fonts draw it.
  }
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw the card.");
  const players = result.players;
  const top = Math.max(...players.map((p) => p.score));
  const tie = players.filter((p) => p.score === top).length !== 1;

  // Flat brand purple with two soft circles (flat colors keep the PNG small).
  ctx.fillStyle = BRAND;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = "#5841c4";
  ctx.beginPath();
  ctx.arc(1110, 70, 220, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(60, 640, 180, 0, Math.PI * 2);
  ctx.fill();

  // The mark and the name.
  roundRect(ctx, 72, 56, 72, 72, 18);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.fillStyle = BRAND;
  ctx.font = `900 50px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("?", 108, 90);
  ctx.fillStyle = CORAL;
  ctx.beginPath();
  ctx.arc(126, 112, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 40px ${FONT}`;
  ctx.fillText("Who Am I?", 164, 92);

  // The headline.
  ctx.textAlign = "center";
  ctx.font = `900 84px ${FONT}`;
  ctx.fillText(fit(ctx, headline(players), 1040), CARD_WIDTH / 2, 222);

  // Two score cards, 120 pixels apart, with "vs" in the middle of the gap between them (the
  // winner's 8-pixel ring reaching 4 pixels into it still leaves it clear).
  const cardW = 420;
  const cardH = 200;
  const y = 300;
  players.slice(0, 2).forEach((p, i) => {
    const x = i === 0 ? 120 : CARD_WIDTH - 120 - cardW;
    const won = !tie && p.score === top;
    roundRect(ctx, x, y, cardW, cardH, 32);
    ctx.fillStyle = CREAM;
    ctx.fill();
    if (won) {
      ctx.lineWidth = 8;
      ctx.strokeStyle = AMBER;
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.fillStyle = INK;
    ctx.font = `800 42px ${FONT}`;
    ctx.fillText(fit(ctx, p.name, cardW - 60), x + cardW / 2, y + 58);
    ctx.font = `900 96px ${FONT}`;
    ctx.fillStyle = won ? BRAND : INK;
    ctx.fillText(String(p.score), x + cardW / 2, y + 140);
  });
  ctx.fillStyle = "#e4defa";
  ctx.font = `900 48px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("vs", CARD_WIDTH / 2, y + cardH / 2);

  // The footer: what was played, and where.
  ctx.font = `700 30px ${FONT}`;
  ctx.textAlign = "left";
  ctx.fillStyle = "#e4defa";
  ctx.fillText(fit(ctx, `${result.pack} · ${result.rounds} ${result.rounds === 1 ? "round" : "rounds"}`, 640), 72, 572);
  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText(SITE, CARD_WIDTH - 72, 572);

  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not draw the card."))), "image/png"));
  return { blob, url: URL.createObjectURL(blob) };
}

/** The file a share sheet or a download gets. */
export function cardFile(blob) {
  return new File([blob], "who-am-i-result.png", { type: "image/png" });
}

/**
 * Shares the card through the phone's share sheet when it can share files, and saves it as a
 * file otherwise. Returns "shared", "cancelled", "saved" or "failed".
 */
export async function shareCard(blob, text) {
  const file = cardFile(blob);
  const data = { files: [file], title: "Who Am I?", text };
  let can = false;
  try {
    can = typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  } catch {
    can = false;
  }
  if (can) {
    try {
      await navigator.share(data);
      return "shared";
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
      // A share sheet that failed for another reason: save it instead.
    }
  }
  return saveCard(blob);
}

/** Saves the card as a file (a download), with nothing sent anywhere. */
export function saveCard(blob) {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "who-am-i-result.png";
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return "saved";
  } catch {
    return "failed";
  }
}

/** Whether this browser can hand a picture file to a share sheet. */
export function canShareFiles() {
  try {
    const probe = new File([new Uint8Array(8)], "probe.png", { type: "image/png" });
    return typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}
