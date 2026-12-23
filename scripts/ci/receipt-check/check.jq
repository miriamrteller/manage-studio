# Lists what the receipt reader got wrong, or nothing when it read the receipt right.
.reading as $r | [
  (if $r.expenseDate == $d then empty else "date \($r.expenseDate) (expected \($d))" end),
  (if (($r.supplierName // "") | contains($s)) then empty else "supplier \($r.supplierName)" end),
  (if $r.supplierTaxId == $t then empty else "tax number \($r.supplierTaxId) (expected \($t))" end),
  (if $r.totalMinor == $total then empty else "total \($r.totalMinor) (expected \($total))" end),
  (if $r.vatMinor == $vat then empty else "VAT \($r.vatMinor) (expected \($vat))" end)
] | join("; ")
