import { describe, expect, it } from "vitest";
import {
  basePatentNumber,
  extractPatentNumbers,
  normalizePatentNumber,
  verifyCitations,
} from "@/lib/report/verify";
import type { Patent } from "@/lib/types";

function patent(num: string): Patent {
  return {
    patent_number: num,
    title: "t",
    assignee: "a",
    snippet: "s",
    publication_date: "2024-01-01",
    country: "CN",
    source: "local_cache",
    source_url: `https://patents.google.com/patent/${num}/zh`,
    retrieved_date: "2026-07-07",
    verified: true,
  };
}

describe("报告引用校验（lib/report/verify）", () => {
  it("归一化与基础号", () => {
    expect(normalizePatentNumber("cn 113698874 a")).toBe("CN113698874A");
    expect(basePatentNumber("CN113698874A")).toBe("CN113698874");
    expect(basePatentNumber("US11234567B2")).toBe("US11234567");
    expect(basePatentNumber("CN202310234296")).toBe("CN202310234296");
  });

  it("提取文中专利号（大小写 / 空格 / 不同国家）", () => {
    const md = "参见 CN113698874A、CN 102417801 B，以及 US11234567B2 和 WO2021/123456A1；3D 打印、CNC 加工不是专利号。";
    expect(extractPatentNumbers(md)).toEqual([
      "CN113698874A",
      "CN102417801",
      "US11234567B2",
      "WO2021/123456A1",
    ]);
  });

  it("合并引用（US…/US…）按 / 拆开；WO2021/123456A1 的 / 不拆", () => {
    const md = "见 US9017771B2/US8541481B2 与 US10232093B2/US10456509B2/US7947366B2，以及 WO2021/123456A1。";
    expect(extractPatentNumbers(md)).toEqual([
      "US9017771B2",
      "US8541481B2",
      "US10232093B2",
      "US10456509B2",
      "US7947366B2",
      "WO2021/123456A1",
    ]);
  });

  it("外观设计专利号（USD…S1）也能提取并校验", () => {
    const md = "外观设计见 USD679403S1 与 US D737435 S1，另有 USD999999S1 不存在。";
    expect(extractPatentNumbers(md)).toEqual(["USD679403S1", "USD737435", "USD999999S1"]);
    const rep = verifyCitations(md, [patent("USD679403S1"), patent("USD737435S1")]);
    expect(rep.ok).toBe(false);
    expect(rep.unknown).toEqual(["USD999999S1"]);
  });

  it("报告只引用入选专利 → ok（允许省略种类码）", () => {
    const md = "## 1. Executive Summary\n\nCN113698874A 的 180 天降解率 ≥ 90%；另见 CN113698874 与 CN102417801B。";
    const rep = verifyCitations(md, [patent("CN113698874A"), patent("CN102417801B")]);
    expect(rep.ok).toBe(true);
    expect(rep.unknown).toEqual([]);
    expect(rep.cited).toHaveLength(3);
  });

  it("出现未入选 / 不存在的专利号 → ok=false 并列出 unknown", () => {
    const md = "参考 CN113698874A、CN999999999A 与 US7654321B2。";
    const rep = verifyCitations(md, [patent("CN113698874A")]);
    expect(rep.ok).toBe(false);
    expect(rep.unknown).toEqual(["CN999999999A", "US7654321B2"]);
  });

  it("空报告 / 无引用时 ok=true", () => {
    expect(verifyCitations("", [])).toEqual({ ok: true, cited: [], unknown: [] });
    expect(verifyCitations("没有引用任何专利。", [patent("CN113698874A")]).ok).toBe(true);
  });
});
