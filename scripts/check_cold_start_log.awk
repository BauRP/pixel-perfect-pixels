# Only a measured layout from this PID after this exact launch marker counts.
$6 == "NovaColdStart:" && $7 == marker && NF == 7 { boundary = 1; ready = 0; next }
boundary && $3 == pid && /\[NovaBoot\] layout-js-ready/ { ready = 1 }
END { exit !(boundary && ready) }
