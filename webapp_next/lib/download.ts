/** 浏览器端文件下载工具（纯静态应用，无服务端）。 */

/** 触发浏览器下载一个 Blob。 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 延迟回收：过早 revoke 会让部分浏览器把仍在写入的下载标记为已取消
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** 导出文件名：`RD-Report-YYYY-MM-DD.{ext}`（FR-06）。 */
export function exportFileName(ext: "docx" | "pptx" | "md", date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `RD-Report-${yyyy}-${mm}-${dd}.${ext}`;
}
