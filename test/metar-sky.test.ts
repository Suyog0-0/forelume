import assert from "node:assert/strict";
import test from "node:test";
import { coverFraction, gustKmh, parseSky } from "../src/metarSky.ts";

test("reads every observed layer with its base in feet", () => {
  const sky = parseSky("METAR VNKT 181245Z 24008KT 6000 FEW020 SCT035CB BKN100 18/09 Q1016 NOSIG");
  assert.deepEqual(sky, {
    kind: "layers",
    layers: [
      { cover: "FEW", baseFt: 2000, convective: null },
      { cover: "SCT", baseFt: 3500, convective: "CB" },
      { cover: "BKN", baseFt: 10000, convective: null },
    ],
  });
});

test("ignores cloud in trend groups and handles clear and obscured skies", () => {
  assert.deepEqual(parseSky("VNKT 180045Z 00000KT 5000 BR NSC 06/05 Q1020 TEMPO BKN010"), { kind: "clear", code: "NSC" });
  assert.deepEqual(parseSky("VNKT 180045Z VRB02KT CAVOK 10/02 Q1018"), { kind: "clear", code: "CAVOK" });
  assert.deepEqual(parseSky("VNKT 180045Z 00000KT 0400 FG VV002 05/05 Q1021"), { kind: "vertical-visibility", ft: 200 });
  assert.deepEqual(parseSky("VNKT 180045Z 00000KT 3000 HZ 12/04 Q1017 BECMG FEW030"), { kind: "not-reported" });
  assert.deepEqual(parseSky(""), { kind: "not-reported" });
});

test("cover fraction follows the okta ranges", () => {
  assert.equal(coverFraction("OVC"), 1);
  assert.equal(coverFraction("FEW"), 3 / 16);
});

test("a gust is read from the wind group, and only from there", () => {
  assert.equal(gustKmh("METAR VNKT 200900Z 23012G25KT 7000 FEW015 18/02 Q1019"), 25 * 1.852);
  assert.equal(gustKmh("METAR VNKT 200900Z VRB08G20KT CAVOK"), 20 * 1.852);
  assert.equal(gustKmh("METAR VNKT 200900Z 23003KT 7000 FEW015 18/02 Q1019 NOSIG"), null);
});
