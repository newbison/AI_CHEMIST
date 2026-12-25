import { describe, expect, it } from "vitest";
import { extractJson } from "@/lib/json";

describe("宽松 JSON 提取（lib/json）", () => {
  it("纯 JSON 对象", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });

  it("```json 代码块", () => {
    const text = '好的，结果如下：\n```json\n{"a":[1,2]}\n```\n完毕';
    expect(extractJson(text)).toEqual({ a: [1, 2] });
  });

  it("前后带解释文字的对象 / 数组", () => {
    expect(extractJson('分析如下 {"strategies":[{"query":"x"}]} 以上')).toEqual({
      strategies: [{ query: "x" }],
    });
    expect(extractJson('["a","b"] extra')).toEqual(["a", "b"]);
  });

  it("无法解析 → null（不抛异常）", () => {
    expect(extractJson("")).toBeNull();
    expect(extractJson("这不是 JSON")).toBeNull();
  });
});
