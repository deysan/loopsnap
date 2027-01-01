# Runbook: a safe AWS account

For the human (T-13.5). Nobody else does these steps: the agent has no access to AWS at all and never needs a password, a key or a code from you.

When: right after T-13.6, and not before. **The free 6 months start with the sign-up** ([ADR 0016](../adr/0016-api-hosting.md)).

Time: about an hour, and another one for the credits in step 7. Cost: $0.

**Keep out of the repo, the chat and Slack**: the account number, the root email, every password, and screenshots that show them. The repo is public.

The linked pages were read on 2027-01-01. The names of buttons in the console were not checked. If a step looks different, follow the linked page, and tell the agent.

## 1. Create the account
**First a check: have you really never had an AWS account?** Also none that is closed, from a course or an old email address. Look through your mailboxes for "Amazon Web Services". With an earlier account there is no free plan and there are no credits. Then stop here and tell the agent: the whole plan rests on it.

1. Use an email address that has two-factor sign-in itself. An alias such as `you+aws@…` is fine.
   *Why: whoever reads this mailbox can reset the root password.*
2. Choose **Sign up for AWS (advanced)** ([steps](https://docs.aws.amazon.com/accounts/latest/reference/getting-started.html), [comparison](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html)).
   *Why: the new, short sign-up has no root user, and it chooses the Region for you. We want Frankfurt.*
3. Choose the **Free** plan, and the free Basic support. AWS asks for a payment method here.
   *Why: on the free plan nothing is charged to it. It is the strongest limit there is.*
4. In the billing console, open **Credits** and write down how much there is and when it expires.
   *Why: AWS's pages contradict each other, 6 or 12 months.*
5. Put two dates in your calendar: **in 5 months** "AWS: last recording (T-16.5), then delete", and **in 6 months** "AWS account closes".
   *Why: the plan cannot be extended. Everything in the account is deleted 90 days after it ended.*

**Never press "Upgrade plan".** From then on your card is billed when the credits are gone, and there is no way back.

**Do not** turn on AWS Organizations, Control Tower or an organization instance of IAM Identity Center.
*Why: joining an organization upgrades the account to the paid plan at once, and by the Terms it can no longer use these credits.*

## 2. Secure the root user
The root user can do everything, and no rule can limit it.

1. Sign in as root → **Security credentials** → **Assign MFA device**. Use a passkey or a security key.
   *Why: these do not work on a fake sign-in page. AWS asks for MFA within 14 days anyway.*
2. Add a second one, on another device or key.
   *Why: losing the only one locks you out.*
3. On the same page, **Access keys** must be empty. Never create one here. The course does it in lesson 090; we do not.
   *Why: such a key has full power and never expires.*
4. **Account** → "IAM user and role access to Billing information" → **Activate**.
   *Why: only root can do this, and without it your admin cannot see the costs.*

## 3. Create your admin identity
An IAM user with a passkey, and short-lived credentials on the command line.

*Why not IAM Identity Center, which AWS recommends for people? To manage access to the account it needs an organization, and that costs you the credits.*

1. **IAM** → **Users** → **Create user**. Name: `admin`. Allow access to the console, with a password of its own.
2. Attach the policy `AdministratorAccess`.
3. Open the user → **Security credentials** → **Assign MFA device**: a passkey. Create **no access key**.
4. Sign out as root, and sign in as `admin`. From now on root is only for what nobody else can do, such as closing the account.
5. On your Mac, install the AWS CLI, version 2.32.0 or newer, then run:
   ```bash
   aws login --profile loopsnap-admin
   aws sts get-caller-identity --profile loopsnap-admin
   ```
   The second answer must end in `user/admin`, not in `root`.
   *Why: `aws login` uses your sign-in from the browser. Its credentials change every 15 minutes, and the session ends after 12 hours at most. So no lasting key is on your disk.*

**While you are signed in, every program on your Mac can use your admin rights**, also code from this repo and its packages. So:
- Do not run `pnpm install`, `pnpm dev`, tests or an agent on the Mac until you have signed out. The checks also work in **CloudShell** in the console, where nothing is stored on the Mac.
- End every session with:
  ```bash
  unset AWS_PROFILE
  aws logout --profile loopsnap-admin
  ```

## 4. Set the Region
1. Choose **Europe (Frankfurt), eu-central-1** in the menu at the top right. Look at it each time before you create something.
2. Set it for the command line:
   ```bash
   aws configure set region eu-central-1 --profile loopsnap-admin
   ```
*Why: prices, resources and data belong to one Region. Something forgotten in another one costs credits and is easy to miss. CloudFront, IAM and Budgets belong to no Region; that is normal.*

## 5. Budget alerts
**Billing and Cost Management** → **Budgets** → **Create budget** → **Customize** → **Cost budget**. All three are free. Start from the activity "Set up a cost budget" in the widget **Explore AWS** on the home page of the console: it brings the first $20.

| Name | Period, amount | Setting | Alerts by email |
|---|---|---|---|
| `loopsnap-day` | daily, $0.50 | Credits **excluded** | 100 % of the actual cost |
| `loopsnap-usage` | monthly, $30 | Credits **excluded** | 50 %, 80 % and 100 % of the actual cost |
| `loopsnap-real-money` | monthly, $1 | Credits **included** | 1 % of the actual cost |

*Why three: while credits pay, the real cost is $0, and an ordinary budget stays silent.*
- *`loopsnap-day` writes for every day on which the system ran ($2.87 a day, or about $1 for 8 hours). **An email for a day without work means that something was forgotten**: run the [check](aws-delete.md#check-that-nothing-is-left).*
- *`loopsnap-usage` is about 10 full days in a month.*
- *`loopsnap-real-money` must never write. If it does, the account is no longer on the free plan.*

**A budget warns, it does not stop anything.** It is updated up to three times a day, 8 to 12 hours apart, so the email comes late.

## 6. Check what the plan allows
Open **CloudShell** in the console (or use your terminal) and ask whether the two free sizes of the database exist with PostgreSQL 18:

```bash
for v in $(aws rds describe-db-engine-versions --region eu-central-1 --engine postgres \
  --query 'DBEngineVersions[?starts_with(EngineVersion, `"18."`)].EngineVersion' --output text); do
  for c in db.t4g.micro db.t3.micro; do
    echo "$v on $c: $(aws rds describe-orderable-db-instance-options --region eu-central-1 --engine postgres \
      --engine-version "$v" --db-instance-class "$c" --query 'length(OrderableDBInstanceOptions)' --output text)"
  done
done
```

It shows each version 18 that RDS has, and a number for both sizes. Any number above 0 is fine: tell the agent the version and the size. If all are 0, T-13.3 takes PostgreSQL 17 with a function `uuidv7()` of our own, as the ADR describes.
*Why: AWS's table of instance classes names these sizes only up to version 17. This asks the service itself, and creates nothing.*

## 7. Earn the other $100
In the widget **Explore AWS**, filter by "Earn AWS credits". Each activity brings $20, five are enough, and the credits appear within about 30 minutes. Each has a date until which it counts. **Delete what an activity created**, and prove it with the [check](aws-delete.md#check-that-nothing-is-left).

| Activity | For us |
|---|---|
| Cost budget with AWS Budgets | step 5 |
| Database with Amazon RDS | T-13.3 creates one anyway. Start it from the widget |
| Instance with Amazon EC2 | start the smallest one, then terminate it. Ten minutes |
| Table with Amazon DynamoDB | an empty table, then delete it |
| Web app with AWS Lambda | a function with an address. Delete it |
| Model in the Amazon Bedrock playground | one question, if one of the others does not work |
| Web app with AWS Amplify | not needed; it creates the most |

Source: [Earning additional credits](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans-activities.html). $100 is already enough for 35 full days, so this is a reserve, not a must.

## How it is checked
**You** run the commands and paste the output to the agent. They only read, and they print no account number. Look at the output before you paste it. Sign out at the end (step 3).

```bash
export AWS_PROFILE=loopsnap-admin AWS_PAGER=""
```

| Step | Command | Must show |
|---|---|---|
| 1. Plan, credits, end date | `aws freetier get-account-plan-state --region us-east-1 --query '[accountPlanType,accountPlanStatus,accountPlanRemainingCredits.amount,accountPlanExpirationDate]'` | `FREE`, `ACTIVE`, the credits, a date in 6 months |
| 1. No organization | `aws organizations describe-organization --query 'Organization.Id'` | the error `AWSOrganizationsNotInUseException` |
| 2. Root MFA, no root keys | `aws iam get-account-summary --query 'SummaryMap.[AccountMFAEnabled,AccountAccessKeysPresent]'` | 1, then 0 |
| 3. Who am I | `aws sts get-caller-identity --query "contains(Arn, ':user/admin')"` | `true` |
| 3. Admin has MFA | `aws iam list-mfa-devices --user-name admin --query 'length(MFADevices)'` | 1 or more |
| 3. No lasting keys | `aws iam list-access-keys --user-name admin --query 'length(AccessKeyMetadata)'` | 0 |
| 3. No other users | `aws iam list-users --query 'Users[].UserName'` | only `admin` |
| 4. Region | `aws configure get region` | `eu-central-1` |
| 5. Budgets | `aws budgets describe-budgets --account-id "$(aws sts get-caller-identity --query Account --output text)" --query 'Budgets[].[BudgetName,TimeUnit,BudgetLimit.Amount]'` | the three budgets |
| 6. PostgreSQL 18 | the command of step 6 | above 0 at least once |

Only you can see these: the second passkey of root, two-factor sign-in of the mailbox, the calendar entries, and that a budget email arrives.

Do not use the Cost Explorer on the command line (`aws ce …`): each request costs $0.01. In the console it is free.

## When something goes wrong

| What | What to do |
|---|---|
| A key or a session of `admin` may have leaked | The steps [below](#if-admin-has-leaked) |
| You see costs you do not know | Billing → **Bills**, by service and Region. Then the [check for what is left](aws-delete.md#check-that-nothing-is-left), in every Region |
| Lost the passkey of `admin` | Sign in as root, remove the old device, add a new one |
| Lost all passkeys of root | AWS's recovery with the email and phone number of the account |
| The plan shows `PAID` | There is no way back. Delete everything the same day, then decide: the card is billed when the credits are gone |

### If `admin` has leaked
1. `aws logout --profile loopsnap-admin` on the Mac.
2. Sign in **as root**, not as `admin`: you would lock yourself out. Attach `AWSDenyAll` to `admin`, remove its console access and its keys.
3. Check root itself: only your own MFA devices, no access key.
4. Look for doors that somebody left open: all users, their access keys, all roles **with their trust policies**, all identity providers. Delete what you do not know. A role that trusts a foreign account keeps working when `admin` is gone.
5. CloudTrail → Event history. IAM events are only in **us-east-1**, the others in the Region where they happened.
6. Nothing in this account has to stay. If you are not sure, [delete everything](aws-delete.md) and close the account. That also ends the credits.
7. Otherwise make a new admin (step 3) and delete the old one.

## The end
Nothing has to be done: the account closes by itself after 6 months. Better is to close it on purpose after T-16.5: [delete everything](aws-delete.md), then, as root, **Account** → **Close account**. A second account gets no credits again.

## Pages behind this runbook
Opened on 2027-01-01: [Free Tier FAQs](https://aws.amazon.com/free/free-tier-faqs/), [Terms](https://aws.amazon.com/free/terms/), [IAM best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html), [MFA for root](https://docs.aws.amazon.com/IAM/latest/UserGuide/enable-mfa-for-root.html), [access to Billing](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/control-access-billing.html), [`aws login`](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html), [Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) and [their price](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/), [plan state](https://docs.aws.amazon.com/cli/latest/reference/freetier/get-account-plan-state.html). All sources: [ADR 0016](../adr/0016-api-hosting.md#sources).
