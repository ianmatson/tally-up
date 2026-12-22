---
title: "Track a fitness challenge in a spreadsheet"
description: "Build a group fitness challenge tracker in Google Sheets with a log, totals, a leaderboard and days ahead or behind. Formulas you can copy."
order: 8
goals: [10000-pushups-in-a-month, 100-miles-in-a-month]
---

You do not need an app to run a challenge. A shared Google Sheet with two tabs does it. This takes about 15 minutes.

## Tab 1: Log

Name the first tab `Log`, with these columns. Everybody adds a row each time they do something.

| A: Date | B: Name | C: Activity | D: Amount |
| --- | --- | --- | --- |
| 2027-01-01 | Ana | Pushups | 40 |
| 2027-01-01 | Ben | Miles | 3.1 |

Select column C, choose **Data → Data validation**, and make it a dropdown with your activities. Do the same for the names. One person typing "Push ups" breaks every total.

## Tab 2: Summary

Put your settings at the top:

| Cell | What goes in it |
| --- | --- |
| B1 | Start date |
| B2 | End date |
| B3 | Target, such as 10000 |

Then add the formulas.

**Total so far**, in B5:

```
=SUMIF(Log!C:C, "Pushups", Log!D:D)
```

**Share done**, in B6:

```
=B5 / B3
```

**Share of time gone**, in B7. This counts today as finished:

```
=MEDIAN(0, 1, (TODAY() - B1 + 1) / (B2 - B1 + 1))
```

**Days ahead or behind**, in B8. A negative number means behind:

```
=(B6 - B7) * (B2 - B1 + 1)
```

**Leaderboard**, in D1:

```
=QUERY(Log!A:D, "select B, sum(D) where C = 'Pushups' group by B order by sum(D) desc label sum(D) 'Total'", 1)
```

## With more than one activity

Repeat the total and the share done for each activity. For the overall score, stop each share at 100% and take the average:

```
=AVERAGE(MIN(1, pushup_share), MIN(1, mile_share))
```

Replace the two names with the cells that hold them. Stopping at 100% matters. Without it, one keen runner can hide the fact that nobody is doing pushups.

## Where a spreadsheet gets annoying

- **Logging on a phone.** Opening Sheets, finding the last row and typing in four cells is slow enough that people put it off.
- **Accidents.** Anyone can delete a formula. Protect the Summary tab with **Data → Protect sheets and ranges**.
- **Silence.** A sheet does not tell anyone that Ben just did 50 pushups, and that is what makes the others do theirs.

If those start to bother you, [Tally Up](/) does the same sums, has a log button and a group feed, and is free. We wrote an honest [comparison](/compare/spreadsheet) of the two.
