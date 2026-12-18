# AWS sandbox check

> **Not used.** Forelume does not deploy to AWS: GitHub Actions runs ingestion and the health check, Neon stores the data, and Vercel hosts the app (see `architecture.md`). This checklist is kept only as a record of the original plan.

Fill this from the actual school/lab sandbox before deployment. Do not mark rows complete from repository code alone.

| Check | Result / notes |
|---|---|
| Region and session timer | Not checked. |
| Resources survive session end | Not checked. |
| Create/delete private S3 bucket | Not checked. |
| Create/test default Lambda | Not checked. |
| Create IAM Lambda role or use provided role | Not checked. |
| Create EventBridge schedule | Not checked. |
| Create CloudWatch alarm (stop before creation if testing permissions) | Not checked. |
| Lambda can reach NOAA, Open-Meteo, and Neon | Not checked. |
| Mentor confirmed Open-Meteo terms for this project | Not checked. |
