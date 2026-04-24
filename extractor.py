"""
LineLint — PDF Invoice Extractor GUI
Drop a PDF invoice to extract line items and export to Excel.
"""

import os
import sys
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
from pathlib import Path

from extractor_core import COLUMNS, extract_line_items, export_to_excel

try:
    from tkinterdnd2 import TkinterDnD, DND_FILES
    DND_AVAILABLE = True
except ImportError:
    DND_AVAILABLE = False


class App:
    def __init__(self, root):
        self.root = root
        self.root.title("LineLint — PDF Invoice Extractor")
        self.root.geometry("780x560")
        self.root.resizable(True, True)
        self.root.configure(bg="#F0F4F8")
        self.items = []
        self.source_name = ""
        self._build_ui()

    def _build_ui(self):
        # Banner
        banner = tk.Frame(self.root, bg="#1F4E79", height=52)
        banner.pack(fill="x")
        tk.Label(
            banner, text="LineLint  •  PDF Invoice Extractor",
            font=("Helvetica", 16, "bold"), fg="white", bg="#1F4E79"
        ).pack(pady=12)

        # Drop zone
        drop_frame = tk.Frame(self.root, bg="#F0F4F8")
        drop_frame.pack(fill="x", padx=24, pady=(16, 8))
        self.drop_label = tk.Label(
            drop_frame,
            text="Drop a PDF invoice here\nor click to browse",
            font=("Helvetica", 13), fg="#4A6FA5", bg="#D6E4F0",
            relief="groove", bd=2, height=4, cursor="hand2",
        )
        self.drop_label.pack(fill="x", ipady=6)
        self.drop_label.bind("<Button-1>", self._browse_file)
        if DND_AVAILABLE:
            self.drop_label.drop_target_register(DND_FILES)
            self.drop_label.dnd_bind("<<Drop>>", self._on_drop)

        # Status bar
        self.status_var = tk.StringVar(value="Ready — waiting for a PDF.")
        tk.Label(
            self.root, textvariable=self.status_var,
            font=("Helvetica", 10), fg="#555", bg="#F0F4F8", anchor="w"
        ).pack(fill="x", padx=26)

        # Preview table
        table_frame = tk.Frame(self.root, bg="#F0F4F8")
        table_frame.pack(fill="both", expand=True, padx=24, pady=(6, 0))
        self.tree = ttk.Treeview(table_frame, columns=COLUMNS, show="headings", height=14)
        col_px = [70, 70, 220, 45, 45, 55, 80, 80, 35]
        for col, px in zip(COLUMNS, col_px):
            self.tree.heading(col, text=col)
            anchor = "w" if col == "DESCRIPTION" else "center"
            self.tree.column(col, width=px, minwidth=30, anchor=anchor)
        vsb = ttk.Scrollbar(table_frame, orient="vertical", command=self.tree.yview)
        hsb = ttk.Scrollbar(table_frame, orient="horizontal", command=self.tree.xview)
        self.tree.configure(yscrollcommand=vsb.set, xscrollcommand=hsb.set)
        self.tree.grid(row=0, column=0, sticky="nsew")
        vsb.grid(row=0, column=1, sticky="ns")
        hsb.grid(row=1, column=0, sticky="ew")
        table_frame.grid_rowconfigure(0, weight=1)
        table_frame.grid_columnconfigure(0, weight=1)
        self.tree.tag_configure("subtotal", background="#D6E4F0", font=("Helvetica", 9, "bold"))
        self.tree.tag_configure("even", background="#EBF4FB")

        # Bottom bar
        btn_frame = tk.Frame(self.root, bg="#F0F4F8")
        btn_frame.pack(fill="x", padx=24, pady=10)
        self.count_label = tk.Label(
            btn_frame, text="", font=("Helvetica", 10), fg="#555", bg="#F0F4F8"
        )
        self.count_label.pack(side="left", pady=8)
        self.export_btn = tk.Button(
            btn_frame, text="Export to Excel",
            font=("Helvetica", 12, "bold"), bg="#1F4E79", fg="white",
            activebackground="#154060", relief="flat", padx=20, pady=8,
            cursor="hand2", state="disabled", command=self._export,
        )
        self.export_btn.pack(side="right")

    def _on_drop(self, event):
        self._load_pdf(event.data.strip().strip("{}"))

    def _browse_file(self, _=None):
        path = filedialog.askopenfilename(
            title="Select Invoice PDF",
            filetypes=[("PDF files", "*.pdf"), ("All files", "*.*")]
        )
        if path:
            self._load_pdf(path)

    def _load_pdf(self, path: str):
        if not path.lower().endswith(".pdf"):
            messagebox.showerror("Invalid file", "Please select a PDF file.")
            return
        self.status_var.set(f"Parsing: {os.path.basename(path)} …")
        self.root.update_idletasks()
        try:
            self.items = extract_line_items(path)
            self.source_name = Path(path).stem
        except Exception as exc:
            messagebox.showerror("Extraction error", str(exc))
            self.status_var.set("Error during extraction.")
            return
        self._populate_table()
        line_count = sum(1 for i in self.items if not i.get("_is_subtotal"))
        sub_count = len(self.items) - line_count
        self.status_var.set(f"Loaded: {os.path.basename(path)}")
        self.count_label.config(text=f"{line_count} line items  |  {sub_count} subtotals")
        self.export_btn.config(state="normal")
        self.drop_label.config(text=f"Loaded: {os.path.basename(path)}\nDrop another PDF to replace")

    def _populate_table(self):
        for row in self.tree.get_children():
            self.tree.delete(row)
        for i, item in enumerate(self.items):
            values = [item.get(c, "") for c in COLUMNS]
            if item.get("_is_subtotal"):
                tags = ("subtotal",)
            elif i % 2 == 1:
                tags = ("even",)
            else:
                tags = ()
            self.tree.insert("", "end", values=values, tags=tags)

    def _export(self):
        if not self.items:
            return
        path = filedialog.asksaveasfilename(
            title="Save Excel file",
            defaultextension=".xlsx",
            initialfile=f"{self.source_name}_line_items.xlsx",
            filetypes=[("Excel files", "*.xlsx"), ("All files", "*.*")],
        )
        if not path:
            return
        try:
            export_to_excel(self.items, path, self.source_name)
            messagebox.showinfo("Exported", f"Saved to:\n{path}")
            self.status_var.set(f"Exported: {os.path.basename(path)}")
        except Exception as exc:
            messagebox.showerror("Export error", str(exc))


def main():
    root = TkinterDnD.Tk() if DND_AVAILABLE else tk.Tk()
    style = ttk.Style(root)
    style.theme_use("clam")
    style.configure("Treeview", rowheight=22, font=("Helvetica", 9))
    style.configure("Treeview.Heading", font=("Helvetica", 9, "bold"),
                    background="#1F4E79", foreground="white")
    app = App(root)
    if len(sys.argv) > 1 and sys.argv[1].lower().endswith(".pdf"):
        root.after(200, lambda: app._load_pdf(sys.argv[1]))
    root.mainloop()


if __name__ == "__main__":
    main()
