"""Operator commands. Usage: python manage.py promote you@example.com | demote you@example.com | tick"""

import sys

from core import initialize, pool


def main(args):
    initialize()
    if args == ["tick"]:
        from worker import tick

        print(f"{tick()} jobs done")
        return 0
    if len(args) == 2 and args[0] in ("promote", "demote"):
        with pool.connection() as db:
            row = db.execute(
                "UPDATE users SET platform_admin=%s WHERE email=%s RETURNING id",
                (args[0] == "promote", args[1].lower()),
            ).fetchone()
            if row:
                # Old sessions never carry the new right, and a demoted person is out at once.
                db.execute("DELETE FROM sessions WHERE user_id=%s", (row["id"],))
        print("Done." if row else "No user has that email.")
        return 0 if row else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
