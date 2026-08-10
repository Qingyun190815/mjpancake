import { describe, expect, it } from "vitest";
import { CHARACTER_LIST } from "./characters.js";

describe("Kiyosumi roster", () => {
  it("ships all five playable members with built-in portraits and avatars", () => {
    const members = CHARACTER_LIST.filter((character) => character.school === "清澄高中");
    expect(members.map((character) => character.name)).toEqual([
      "宫永咲",
      "片冈优希",
      "染谷真子",
      "原村和",
      "竹井久",
    ]);
    for (const member of members) {
      expect(member.portraitUrl).toMatch(/^\/assets\/characters\/kiyosumi\//);
      expect(member.avatarUrl).toBe(member.portraitUrl);
    }
  });
});
