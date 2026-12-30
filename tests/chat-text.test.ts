// What the chat turns into links, names and GIFs. Run: node --test tests/chat-text.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { gif, isJumbo, pieces, safeLink } from "../src/lib/chat/text.ts";

const people = [{ id: 1, name: "Pat Jones" }, { id: 2, name: "Austin Hansen" }];
const links = (s: string) => pieces(s, people).filter((p) => p.kind === "link").map((p) => p.href);

test("only plain web addresses become links", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,<script>", "file:///etc/passwd", "vbscript:x", "https://google.com@evil.com/", "https://localhost/x", "ftp://a.com"]) {
    assert.equal(safeLink(bad), null, bad);
    assert.deepEqual(links(bad), [], bad);
  }
  assert.deepEqual(links("see https://www.mlb.com/scores."), ["https://www.mlb.com/scores"]);
});
test("a look-alike address shows what it really is", () => {
  assert.match(pieces("https://аpple.com", people)[0].text, /^xn--/);
});
test("nothing is lost or changed around links and names", () => {
  const s = "hey @pat jones, (https://a.com/b) <b>hi</b>";
  assert.deepEqual(pieces(s, people).map((p) => p.text), ["hey ", "@Pat Jones", ", (", "a.com/b", ") <b>hi</b>"]);
});
test("GIFs only from Giphy and Tenor", () => {
  assert.deepEqual(gif("https://giphy.com/gifs/baseball-mlb-3o7TKSjRrfIPjeiVyM"), { src: "https://i.giphy.com/3o7TKSjRrfIPjeiVyM.webp" });
  assert.deepEqual(gif("https://media.tenor.com/abc/x.gif"), { src: "https://media.tenor.com/abc/x.gif" });
  assert.deepEqual(gif("https://tenor.com/view/dance-gif-123"), { ask: "https://tenor.com/view/dance-gif-123" });
  for (const bad of ["https://evil.com/x.gif", "https://giphy.com.evil.com/gifs/a-1", "http://media.tenor.com/a/x.gif", "https://tenor.com/users/x"]) assert.equal(gif(bad), null, bad);
});
test("a lone emoji is shown large", () => {
  assert.ok(isJumbo("🔥") && isJumbo("⚾️ 🏆"));
  assert.ok(!isJumbo("12") && !isJumbo("🔥 wow"));
});
