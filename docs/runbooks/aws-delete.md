# Runbook: delete everything in AWS

For the human, after every work session and at the end for good. AWS runs only while we work on it ([ADR 0016](../adr/0016-api-hosting.md)), and what is forgotten eats the credits: a load balancer $0.65 a day, the database $0.55, a task $0.80.

Two ways to end a day:
- **You go on tomorrow**: you may leave it running. A night of 16 hours costs about $2.
- **Everything else**: delete, then run the [check](#check-that-nothing-is-left).

Stopping is not deleting. A stopped database starts by itself after 7 days, and a load balancer cannot be stopped at all.

The names of buttons were not checked in the console. If a step looks different, tell the agent.

## Before you delete
Is the proof saved ([list](#what-we-keep-as-proof))? Is there something in the database that you want back? Then make a snapshot. Demo data comes back with the seed, so usually you need none.

## Delete in this order
Each part is used by one above it, so another order ends in errors. From Epic 16 on, `terraform destroy` does this; the check stays the same.

| # | What | Made in | Watch out |
|---|---|---|---|
| 1 | CloudFront: disable the distribution, wait, delete it, then its VPC origin | T-13.7, T-16.4 | It takes some minutes until it can be deleted. Do not choose a flat-rate pricing plan when you make it, also not the free one: it must be canceled first, and the distribution can be deleted only after the billing month |
| 2 | ECS services `api` and `worker`, then the cluster | T-13.7, T-B.10 | "Force delete" stops the tasks. The Express Mode service of the comparison (T-13.7) goes the same day; it deletes its load balancer itself |
| 3 | Load balancer, then the target group | T-13.7 | Deleting the ECS service does not delete them |
| 4 | RDS instance | T-13.3 | Switch deletion protection off first. Final snapshot only if you need it. **Do not keep the automated backups** |
| 5 | Secrets | T-13.3, T-13.7, T-B.10 | They wait at least 7 days, without a charge. The same name is taken until then |
| 6 | Alarms and log groups | T-13.7, T-B.10 | Save the logs of a deploy first. ECS does not delete them |
| 7 | S3 buckets: empty, then delete | T-14.3, T-16.1 | The bucket with the Terraform state goes last of all |
| 8 | Images and repositories in ECR | T-13.1 | May stay between sessions ($0.10 per GB and month) |
| 9 | VPC with subnets and security groups | T-13.1 | Free, may stay between sessions. If it cannot be deleted, something above is still there |
| 10 | IAM roles and the OIDC provider | T-13.2, T-13.7 | Free, may stay between sessions |

Your user, the MFA devices and the budgets stay until the account closes.

## Check that nothing is left
Run it with your own profile and paste the output to the agent. The commands print names, not the account number. **An error message can contain it**, so look before you paste.

```bash
export AWS_PROFILE=loopsnap-admin AWS_REGION=eu-central-1 AWS_PAGER=""
q() { echo "== $1"; shift; aws "$@" --output text; }
q "ECS clusters"           ecs list-clusters --query 'length(clusterArns)'
q "load balancers"         elbv2 describe-load-balancers --query 'LoadBalancers[].LoadBalancerName'
q "databases"              rds describe-db-instances --query 'DBInstances[].DBInstanceIdentifier'
q "database snapshots"     rds describe-db-snapshots --snapshot-type manual --query 'DBSnapshots[].DBSnapshotIdentifier'
q "kept database backups"  rds describe-db-instance-automated-backups --query 'DBInstanceAutomatedBackups[].DBInstanceIdentifier'
q "EC2 instances"          ec2 describe-instances --filters Name=instance-state-name,Values=pending,running,stopping,stopped --query 'Reservations[].Instances[].InstanceId'
q "disks"                  ec2 describe-volumes --query 'Volumes[].VolumeId'
q "reserved addresses"     ec2 describe-addresses --query 'Addresses[].AllocationId'
q "NAT gateways"           ec2 describe-nat-gateways --filter Name=state,Values=pending,available --query 'NatGateways[].NatGatewayId'
q "VPC endpoints"          ec2 describe-vpc-endpoints --query 'VpcEndpoints[].VpcEndpointId'
q "network interfaces"     ec2 describe-network-interfaces --query 'NetworkInterfaces[].NetworkInterfaceId'
q "secrets"                secretsmanager list-secrets --query 'SecretList[].Name'
q "alarms"                 cloudwatch describe-alarms --query 'MetricAlarms[].AlarmName'
q "log groups"             logs describe-log-groups --query 'logGroups[].[logGroupName,storedBytes]'
q "image repositories"     ecr describe-repositories --query 'repositories[].repositoryName'
q "buckets"                s3api list-buckets --query 'Buckets[].Name'
q "own keys"               kms list-aliases --query 'Aliases[?!starts_with(AliasName, `"alias/aws/"`)].AliasName'
q "CloudFront"             cloudfront list-distributions --query 'DistributionList.Items[].[Id,Status,Enabled]'
q "CloudFront origins"     cloudfront list-vpc-origins --query 'VpcOriginList.Items[].Name'
q "own networks"           ec2 describe-vpcs --filters Name=is-default,Values=false --query 'Vpcs[].VpcId'
q "own roles"              iam list-roles --query 'Roles[?!starts_with(Path, `"/aws-service-role/"`)].RoleName'
q "OIDC providers"         iam list-open-id-connect-providers --query 'length(OpenIDConnectProviderList)'
q "DynamoDB tables"        dynamodb list-tables --query 'TableNames'
q "Lambda functions"       lambda list-functions --query 'Functions[].FunctionName'
q "Amplify apps"           amplify list-apps --query 'apps[].name'
```

- **Between sessions**: only log groups, image repositories, buckets, one network, roles, the OIDC provider and, if you wanted it, one snapshot may show up. Everything else is empty, `None` or 0.
- **At the end**: everything is empty, `None` or 0. Look at the roles twice: one that GitHub can use must not stay. If AWS made a role that you do not know, ask the agent before you delete it.

Did something land in another Region by mistake? This looks for the expensive parts in all of them:

```bash
for r in $(aws ec2 describe-regions --query 'Regions[].RegionName' --output text); do
  echo "$r: $(aws elbv2 describe-load-balancers --region "$r" --query 'length(LoadBalancers)' --output text) load balancers," \
    "$(aws rds describe-db-instances --region "$r" --query 'length(DBInstances)' --output text) databases," \
    "$(aws ec2 describe-instances --region "$r" --filters Name=instance-state-name,Values=running,stopped --query 'length(Reservations)' --output text) instances," \
    "$(aws ecs list-clusters --region "$r" --query 'length(clusterArns)' --output text) ECS clusters"
done
```

Then sign out: `unset AWS_PROFILE; aws logout --profile loopsnap-admin` ([why](aws-account.md#3-create-your-admin-identity)).

**Two days later** comes the real proof: the budget `loopsnap-day` no longer writes, and **Bills** shows nothing new except a few cents for what you kept.

Write into the ticket: the date, "nothing left" or what you kept and why, and the credits before and after.

## What we keep as proof
The system is gone after each session, so this is what the portfolio shows. Collect it **before** deleting.

| Proof | From | Where |
|---|---|---|
| Screenshots of the console: service with healthy tasks, target group, database, alarms, costs by service | each ticket that builds something | `docs/tickets/assets/`, named after the ticket |
| A video of 2 to 3 minutes: sign up, post a photo, make a loop, then a deploy and a rollback | T-16.5 | outside of the repo, linked in the README |
| Diagram of the system in AWS, with the network | T-13.7, final in T-16.5 | `docs/architecture.md`, as Mermaid |
| Logs of the deploys | T-13.2, T-16.2 | public runs of GitHub Actions. They are not kept for ever, so save one good run as a file, too |
| Terraform code and the summary of a plan | Epic 16 | `infra/`, and the PRs |
| Credits used per session, by service | each session | the ticket; the sum in T-16.5 |
| Times to build everything from nothing and to delete it | T-16.5 | the ticket |

**Never in a screenshot, video or log**: the account number (it is also in ARNs, in the address of an ECR image and at the top right of the console), your email, the values of secrets, and photos or names of real people. The repo is public. Use the demo data.
