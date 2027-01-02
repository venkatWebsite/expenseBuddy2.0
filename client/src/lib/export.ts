import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { format } from "date-fns";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { Transaction } from "./mock-data";
import type { UserProfile } from "./storage";
import { escapeCsvCell } from "./utils";

function triggerWebDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Delay revoking so mobile/Safari browsers finish initiating the download
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function saveAndShareNativeFile(options: {
  fileName: string;
  data: string;
  encoding?: Encoding;
  title: string;
  dialogTitle: string;
}) {
  const writeResult = await Filesystem.writeFile({
    path: options.fileName,
    data: options.data,
    directory: Directory.Cache,
    encoding: options.encoding,
    recursive: true,
  });

  await Share.share({
    title: options.title,
    text: `${options.title} — ${options.fileName}`,
    url: writeResult.uri,
    dialogTitle: options.dialogTitle,
  });
}

export function buildTransactionsCsv(transactions: Transaction[]): string {
  const headers = ["Date", "Type", "Category", "Amount", "Note", "Source"];
  const rows = transactions.map((t) => [
    escapeCsvCell(format(new Date(t.date), "yyyy-MM-dd")),
    escapeCsvCell(t.type),
    escapeCsvCell(t.category),
    escapeCsvCell(t.amount.toFixed(2)),
    escapeCsvCell(t.note || ""),
    escapeCsvCell(
      t.source === "upi"
        ? t.upiAppId === "bank_email" ||
          t.upiAppId === "bank_app" ||
          t.upiAppId === "bank_sms_alert"
          ? t.upiApp || "Bank Alert"
          : `UPI (${t.upiApp || "UPI"})`
        : "Manual",
    ),
  ]);
  // Prefix UTF-8 BOM so Excel/Sheets display currency symbols & Unicode cleanly
  return "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
}

export async function exportTransactionsToCsv(
  transactions: Transaction[],
  periodLabel: string,
): Promise<"downloaded" | "shared"> {
  const safeLabel = periodLabel.replace(/[^a-zA-Z0-9_-]/g, "_");
  const fileName = `ExpenseBuddy_${safeLabel}.csv`;
  const csvContent = buildTransactionsCsv(transactions);

  if (Capacitor.isNativePlatform()) {
    await saveAndShareNativeFile({
      fileName,
      data: csvContent,
      encoding: Encoding.UTF8,
      title: `Expense Buddy CSV (${periodLabel})`,
      dialogTitle: "Save or Share CSV Report",
    });
    return "shared";
  }

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  triggerWebDownload(blob, fileName);
  return "downloaded";
}

export interface PdfCategoryTotal {
  name: string;
  value: number;
  color: string;
}

export async function exportTransactionsToPdf(options: {
  transactions: Transaction[];
  categoryTotals: PdfCategoryTotal[];
  profile: UserProfile | null;
  periodLabel: string;
  income: number;
  totalExpense: number;
  totalBalance: number;
}): Promise<"downloaded" | "shared"> {
  const {
    transactions,
    categoryTotals,
    profile,
    periodLabel,
    income,
    totalExpense,
    totalBalance,
  } = options;

  const currency = profile?.currency || "₹";
  // Helvetica in jsPDF does not include the ₹ glyph; use "Rs." to avoid garbled characters
  const safeCurrency = currency === "₹" ? "Rs." : currency;
  const safeUserName = (profile?.name || "User").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safePeriod = periodLabel.replace(/[^a-zA-Z0-9_-]/g, "_");
  const fileName = `Expense_Report_${safeUserName}_${safePeriod}.pdf`;

  const doc = new jsPDF();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.setTextColor(24, 24, 27);
  doc.text("EXPENSE REPORT", 14, 22);

  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100, 100, 100);
  doc.text(`Prepared for: ${profile?.name || "User"}`, 14, 28);
  doc.text(`Period: ${periodLabel}`, 14, 33);
  doc.text(`Generated on: ${format(new Date(), "PPP p")}`, 14, 38);

  // Summary Box
  doc.setDrawColor(235, 235, 235);
  doc.setFillColor(250, 250, 250);
  doc.roundedRect(14, 45, 182, 35, 3, 3, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(24, 24, 27);
  doc.text("Financial Summary", 20, 52);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Total Income:", 20, 60);
  doc.text(`${safeCurrency} ${income.toLocaleString()}`, 190, 60, { align: "right" });

  doc.text("Total Expenses:", 20, 66);
  doc.text(`${safeCurrency} ${totalExpense.toLocaleString()}`, 190, 66, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.text("Net Balance:", 20, 74);
  doc.text(`${safeCurrency} ${totalBalance.toLocaleString()}`, 190, 74, { align: "right" });

  let currentY = 90;

  if (totalExpense > 0 && categoryTotals.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(24, 24, 27);
    doc.text("Expense Breakdown by Category", 14, currentY);
    currentY += 10;

    categoryTotals.forEach((cat) => {
      const barMaxWidth = 100;
      const barWidth = Math.max((cat.value / totalExpense) * barMaxWidth, 2);
      const hex = cat.color;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);

      doc.setFillColor(r, g, b);
      doc.rect(14, currentY, barWidth, 6, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(24, 24, 27);
      const pct = Math.round((cat.value / totalExpense) * 100);
      doc.text(
        `${cat.name}: ${safeCurrency} ${cat.value.toLocaleString()} (${pct}%)`,
        14 + barWidth + 3,
        currentY + 4.5,
      );
      currentY += 10;

      if (currentY > 270) {
        doc.addPage();
        currentY = 20;
      }
    });
    currentY += 5;
  }

  const tableData = transactions.map((t) => [
    format(new Date(t.date), "dd MMM yyyy"),
    t.category,
    t.note || "-",
    t.type.toUpperCase(),
    `${safeCurrency} ${t.amount.toLocaleString()}`,
  ]);

  autoTable(doc, {
    startY: currentY,
    head: [["Date", "Category", "Note", "Type", "Amount"]],
    body: tableData,
    theme: "grid",
    headStyles: { fillColor: [24, 24, 27], fontStyle: "bold" },
    styles: { font: "helvetica", fontSize: 9, cellPadding: 2.5, overflow: "linebreak" },
    columnStyles: {
      0: { cellWidth: 26 },
      1: { cellWidth: 36 },
      2: { cellWidth: "auto" },
      3: { cellWidth: 20 },
      4: { cellWidth: 30, halign: "right" },
    },
    didDrawPage: (data) => {
      doc.setFontSize(8);
      doc.setTextColor(150, 150, 150);
      doc.text(
        `Page ${data.pageNumber}`,
        doc.internal.pageSize.width / 2,
        doc.internal.pageSize.height - 10,
        { align: "center" },
      );
      doc.text("Expense Buddy", 14, doc.internal.pageSize.height - 10);
    },
  });

  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output("datauristring");
    const base64 = dataUri.includes(",") ? dataUri.split(",")[1] : dataUri;
    await saveAndShareNativeFile({
      fileName,
      data: base64,
      title: `Expense Buddy PDF (${periodLabel})`,
      dialogTitle: "Save or Share PDF Report",
    });
    return "shared";
  }

  const pdfBlob = doc.output("blob");
  triggerWebDownload(pdfBlob, fileName);
  return "downloaded";
}
