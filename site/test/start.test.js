// Starting a party (/start/, site/start/plan.js): one party a device, picked up again rather than
// made twice, and the steps that take it to the Floor or the Table. The browser suite
// (site/test/e2e-home.mjs) starts parties for real.
import { describe, expect, it } from "vitest";
import { MODE_PAGE } from "../../lobby/shared/mode.js";
import { digitsOfPin, nextStep, reusable, startAsks } from "../start/plan.js";

describe("one party a device", () => {
  const saved = { code: "ab12cd", pin: "4827", token: "t0k3n", seat: 0, role: "player" };

  it("picks up the party this tab started, while its seat is still this tab's", () => {
    expect(reusable(saved, "ab12cd")).toBe(true);
  });

  it("makes a new one when there is none, or the saved seat is another party's (one joined with a code)", () => {
    expect(reusable(null, "ab12cd")).toBe(false);
    expect(reusable(saved, null)).toBe(false);
    expect(reusable(saved, "zz99zz")).toBe(false);
    expect(reusable({ ...saved, token: "" }, "ab12cd")).toBe(false);
    expect(reusable({ code: "ab12cd" }, "ab12cd")).toBe(false);
  });
});

describe("taking the party where the host picked", () => {
  const floor = { mode: "party-games" };
  const table = { mode: "turn-based" };

  it("waits for the room's first word", () => {
    expect(nextStep(null, "turn-based")).toEqual({ wait: true });
  });

  it("goes at once when the party is there already (a new party is on the Floor)", () => {
    expect(nextStep(floor, "party-games")).toEqual({ go: MODE_PAGE["party-games"] });
    expect(nextStep({}, "party-games")).toEqual({ go: "/lobby/" });
    expect(nextStep(table, "turn-based")).toEqual({ go: "/party/" });
  });

  it("asks the room to switch once, then waits for it", () => {
    expect(nextStep(floor, "turn-based")).toEqual({ ask: "turn-based" });
    expect(nextStep(floor, "turn-based", true)).toEqual({ wait: true });
    expect(nextStep(table, "party-games")).toEqual({ ask: "party-games" });
  });

  it("does nothing for a room that is not one", () => {
    expect(nextStep(floor, "ship")).toEqual({ wait: true });
  });
});

describe("what a start link asks for", () => {
  it("a game's Play with friends, the old /table/ address, the room's screen", () => {
    expect(startAsks("?game=cork-and-bell")).toEqual({ game: "cork-and-bell", at: null, as: "player" });
    expect(startAsks("?at=table&as=screen")).toEqual({ game: null, at: "turn-based", as: "screen" });
    expect(startAsks("")).toEqual({ game: null, at: null, as: "player" });
    expect(startAsks("?game=<b>&at=moon")).toEqual({ game: null, at: null, as: "player" });
  });

  it("shows a party's code as its four digits", () => {
    expect(digitsOfPin("0427")).toEqual(["0", "4", "2", "7"]);
    expect(digitsOfPin("42")).toEqual([]);
    expect(digitsOfPin(null)).toEqual([]);
  });
});
