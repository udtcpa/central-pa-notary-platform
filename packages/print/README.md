# @central-pa-notary/print

Frontend owns this package. It will hold DOM-free pdf-lib layouts for US Letter invoices, receipts, quotes, and QR signs.

The Worker's PDF renderer imports `renderInvoicePdf` and `renderReceiptPdf`. The backend wires that call in at issue time. The payment-methods block on an invoice or receipt PDF is the snapshotted list, in `sort_order`: label, then `payee_handle` when it is set, then instructions when they are present. `paymentMethodPdfLine` is that line.

No layouts are implemented in this skeleton.
