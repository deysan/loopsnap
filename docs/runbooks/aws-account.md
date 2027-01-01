# Runbook: a safe AWS account

For the human (T-13.0). Nobody else does these steps: the agent creates no account, has no admin rights and never needs a password, a key or a code from you.

When: after you have decided on the hosting ([ADR 0016](../adr/0016-api-hosting.md)). The free 6 months start with the sign-up, so do not sign up weeks before T-13.1 begins.

Time: 30 to 45 minutes. Cost: $0 on the free plan.

**Keep out of the repo, the chat and Slack**: the account number, the root email, every password, and screenshots that show them. The repo is public.

AWS's own pages could not be opened from the agent's sandbox on 2027-01-01, so the names of buttons may differ. If a step looks different, follow the linked page, and tell the agent.

## 1. Create the account
1. Use an email address that has two-factor sign-in itself. An alias such as `you+aws@…` is fine.
   *Why: whoever reads this mailbox can reset the root password.*
2. Read [Compare sign-up options](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html) and choose **Sign up for AWS (advanced)**.
   *Why: the new, short sign-up has no root user, and IAM users cannot open the console there.*
3. Choose the **Free** plan. AWS may ask for a card.
   *Why: on this plan nothing can be billed. It is the strongest limit there is.*
4. In the billing console, open **Credits** and write down how much there is and when it expires.
   *Why: AWS's pages contradict each other, 6 or 12 months.*
5. Put a date in your calendar **5 months from today**: "AWS: upgrade, or save the data and close".
   *Why: after 6 months the free plan closes the account, and the app goes offline. The data is deleted 90 days later.*

**Do not** turn on AWS Organizations, Control Tower or an organization instance of IAM Identity Center.
*Why: joining an organization ends the free plan at once, and with it the use of the credits.*

## 2. Secure the root user
The root user can do everything, and no rule can limit it.

1. Sign in as root → **Security credentials** → **Assign MFA device**. Use a passkey or a security key.
   *Why: these do not work on a fake sign-in page.*
2. Add a second one, on another device or key.
   *Why: losing the only one locks you out.*
3. On the same page, **Access keys** must be empty. Never create one here. The course does in lesson 090; we do not.
   *Why: such a key has full power and never expires.*
4. **Account** → "IAM user and role access to Billing information" → **Activate**.
   *Why: only root can do this, and without it your admin cannot see the costs.*

## 3. Create your admin identity
An IAM user with a passkey, and short-lived credentials on the command line.

*Why not IAM Identity Center, which AWS recommends for people? To manage access to the account it needs an organization, and that costs you the credits. Look at it again after the upgrade to the paid plan.*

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
   *Why: `aws login` uses your sign-in from the browser. Its credentials change every 15 minutes, and the session ends after 12 hours at most, unless you allow more. So no lasting key is on your disk.*

## 4. Choose the Region
1. Take the Region you decided on (proposed: **us-east-1**) in the menu at the top right.
2. Set it for the command line:
   ```bash
   aws configure set region us-east-1 --profile loopsnap-admin
   ```
*Why: prices, resources and personal data belong to one Region. Something forgotten in another one costs money and is easy to miss. Moving later means building everything again.*

## 5. Budget alerts
**Billing and Cost Management** → **Budgets** → **Create budget** → **Customize** → **Cost budget**, monthly. Both are free.

| Name | Amount | Setting | Alerts by email |
|---|---|---|---|
| `loopsnap-usage` | $20 | Credits and refunds **excluded** | 50 %, 80 % and 100 % of the actual cost, 100 % of the forecast |
| `loopsnap-real-money` | $1 | Credits **included** | 1 % and 100 % of the actual cost |

*Why two: while credits pay, the real cost is $0 and an ordinary budget stays silent. The first one shows how fast the credits go. The second one shows the first dollar that you pay yourself. $20 fits option D of the ADR, $17.88 a month; for another option take its number plus 10 %.*

**A budget warns, it does not stop anything.** It is updated up to three times a day, so a mistake can run for half a day before the email comes. Confirm the email address if AWS asks for it.

## 6. Read-only access for the agent
Optional now, needed from T-13.1 on. A user of its own, so that its actions can be told apart from yours in the log.

1. As `admin`: **IAM** → **Users** → **Create user** `agent-readonly`, with console access. You keep the password and the passkey (MFA). No access key.
2. Attach the policies `ViewOnlyAccess` and `SignInLocalDevelopmentAccess`.
   *Why not `ReadOnlyAccess`: it can also read the content of files and tables, so the data of users.*
3. Add this inline policy, named `loopsnap-checks`. It adds the checks below and forbids reading secrets and files, whatever AWS adds to its policies later:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": [
           "budgets:ViewBudget",
           "freetier:GetAccountPlanState",
           "iam:GetAccountSummary",
           "iam:ListAccessKeys",
           "iam:ListAttachedUserPolicies",
           "iam:ListMFADevices",
           "iam:ListUsers",
           "organizations:DescribeOrganization"
         ],
         "Resource": "*"
       },
       {
         "Effect": "Deny",
         "Action": [
           "kms:Decrypt",
           "s3:GetObject",
           "s3:GetObjectVersion",
           "secretsmanager:GetSecretValue",
           "ssm:GetParameter",
           "ssm:GetParameters",
           "ssm:GetParametersByPath",
           "ssm:GetParameterHistory"
         ],
         "Resource": "*"
       }
     ]
   }
   ```
4. When the agent asks for access, **you** run this in a terminal of the sandbox, not through the chat:
   ```bash
   aws login --remote --profile loopsnap-readonly
   ```
   Open the address it prints in a **private** browser window, sign in as `agent-readonly`, and paste the code into that terminal.
   *Why a private window: in the normal one you are `admin`, and the agent would get your rights.*

Before the first time, the sandbox needs the AWS CLI (the agent installs it) and your approval for the AWS hosts in its firewall. Until then, run the checks below yourself with `--profile loopsnap-admin`, and tell the agent only whether each one passed.

## How the agent checks it
Every command only reads. The account number in the answers must not go into the repo or a PR.

| Step | Command (each with `--profile loopsnap-readonly`) | Must show |
|---|---|---|
| Who am I | `aws sts get-caller-identity` | ends in `user/agent-readonly` |
| 1. Plan and end date | `aws freetier get-account-plan-state --region us-east-1` | `FREE`, `ACTIVE`, the credits left, the end date |
| 1. No organization | `aws organizations describe-organization` | the error `AWSOrganizationsNotInUseException` |
| 2. Root MFA, no root keys | `aws iam get-account-summary` | `AccountMFAEnabled` is 1, `AccountAccessKeysPresent` is 0 |
| 3. Admin has MFA | `aws iam list-mfa-devices --user-name admin` | at least one device |
| 3. No lasting keys | `aws iam list-access-keys --user-name admin`, and the same for `agent-readonly` | both lists empty |
| 4. Region | `aws configure get region` | the chosen Region |
| 5. Budgets | `aws budgets describe-budgets --account-id <account number>` | both budgets with their amounts |
| 5. Alerts | `aws budgets describe-notifications-for-budget --account-id <account number> --budget-name loopsnap-usage`, and the same for `loopsnap-real-money` | the limits from step 5 |
| 6. Cannot read secrets | `aws ssm get-parameter --name /loopsnap/access-check` | `AccessDeniedException`, not `ParameterNotFound` |
| 6. Cannot change anything | `aws ec2 create-vpc --cidr-block 10.0.0.0/16 --dry-run` | `UnauthorizedOperation` |

Only you can see these: the second passkey of root, two-factor sign-in of the mailbox, the calendar entry, and that a budget email arrives.

The agent does not use the Cost Explorer API: each request costs $0.01. The console is free.

## When something goes wrong

| What | What to do |
|---|---|
| A key or a session may have leaked | As `admin`: remove the console access and the keys of that user, attach `AWSDenyAll` to it, then look at CloudTrail → Event history |
| You see costs you do not know | Billing → **Bills**, by service and Region. Look in every Region, then delete what nobody needs |
| Lost the passkey of `admin` | Sign in as root, remove the old device, add a new one |
| Lost all passkeys of root | AWS's recovery with the email and phone number of the account |
| The plan turned to `PAID` by itself | Look for an organization first. From then on the card is billed when the credits are gone: check both budgets |

## Undo
Before T-13.1 the account is empty: close it as root under **Account** → **Close account**. Nothing is lost except the credits, which a second account does not get again.

## Pages behind this runbook
Seen as extracts in a search on 2027-01-01, not opened (see the sources of the ADR): [IAM best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html), [MFA for root](https://docs.aws.amazon.com/IAM/latest/UserGuide/enable-mfa-for-root.html), [access to Billing](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/control-access-billing.html), [`aws login`](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html), [longer sign-in sessions](https://aws.amazon.com/blogs/security/extend-aws-sign-in-duration-up-to-90-days-for-aws-cli-sdk-and-mcp/), [policies for job functions](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_job-functions.html), [Budgets](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/), [plan state](https://docs.aws.amazon.com/cli/latest/reference/freetier/get-account-plan-state.html).
