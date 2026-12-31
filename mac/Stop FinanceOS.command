#!/bin/bash
# Stops FinanceOS until you open it or log in again.
exec /bin/bash "$(dirname "$0")/../bin/financeos.sh" stop
