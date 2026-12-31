#!/bin/bash
# Opens FinanceOS. Starts it first if needed, or again if .env or the code changed.
exec /bin/bash "$(dirname "$0")/../bin/financeos.sh" start
