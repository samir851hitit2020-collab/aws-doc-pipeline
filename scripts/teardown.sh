#!/usr/bin/env bash
# Deletes everything this project created. Usage: ./scripts/teardown.sh
set -euo pipefail
PROFILE="${AWS_PROFILE_NAME:-cv-project}"
REGION="${AWS_REGION_NAME:-ap-south-1}"
STACK="${STACK_NAME:-cv-doc-pipeline}"
AWS=(aws --profile "$PROFILE" --region "$REGION")

ACCOUNT=$("${AWS[@]}" sts get-caller-identity --query Account --output text)
echo "This deletes stack '$STACK' and all its data in account $ACCOUNT ($REGION)."
read -r -p "Type the stack name to confirm: " ans; [[ "$ans" == "$STACK" ]] || { echo "Aborted."; exit 1; }

out() { "${AWS[@]}" cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text 2>/dev/null || true; }
for b in "$(out UploadBucketName)" "$(out WebBucketName)"; do
  [[ -n "$b" && "$b" != "None" ]] && { echo "Emptying $b"; "${AWS[@]}" s3 rm "s3://$b" --recursive --only-show-errors || true; }
done

echo "Deleting stack (CloudFront removal can take 5-15 minutes)"
"${AWS[@]}" cloudformation delete-stack --stack-name "$STACK"
"${AWS[@]}" cloudformation wait stack-delete-complete --stack-name "$STACK"

ARTIFACTS="${STACK}-artifacts-${ACCOUNT}-${REGION}"
if "${AWS[@]}" s3api head-bucket --bucket "$ARTIFACTS" 2>/dev/null; then
  "${AWS[@]}" s3 rb "s3://$ARTIFACTS" --force >/dev/null && echo "Deleted $ARTIFACTS"
fi
echo "Teardown complete."
