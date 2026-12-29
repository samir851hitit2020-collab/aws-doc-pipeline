#!/usr/bin/env bash
# Usage: ALERT_EMAIL=you@example.com ./scripts/deploy.sh
set -euo pipefail
PROFILE="${AWS_PROFILE_NAME:-cv-project}"
REGION="${AWS_REGION_NAME:-ap-south-1}"
STACK="${STACK_NAME:-cv-doc-pipeline}"
: "${ALERT_EMAIL:?Set ALERT_EMAIL=you@example.com}"
AWS=(aws --profile "$PROFILE" --region "$REGION")

ACCOUNT=$("${AWS[@]}" sts get-caller-identity --query Account --output text)
echo "Deploying stack '$STACK' to account $ACCOUNT ($REGION) using profile '$PROFILE'."
if [[ "${ASSUME_YES:-}" != "1" ]]; then
  read -r -p "Continue? [y/N] " ans; [[ "$ans" == "y" || "$ans" == "Y" ]] || { echo "Aborted."; exit 1; }
fi

ARTIFACTS="${STACK}-artifacts-${ACCOUNT}-${REGION}"
if ! "${AWS[@]}" s3api head-bucket --bucket "$ARTIFACTS" 2>/dev/null; then
  echo "Creating artifacts bucket $ARTIFACTS"
  "${AWS[@]}" s3api create-bucket --bucket "$ARTIFACTS" --create-bucket-configuration LocationConstraint="$REGION" >/dev/null
  "${AWS[@]}" s3api put-public-access-block --bucket "$ARTIFACTS" \
    --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  "${AWS[@]}" s3api put-bucket-lifecycle-configuration --bucket "$ARTIFACTS" \
    --lifecycle-configuration '{"Rules":[{"ID":"expire","Status":"Enabled","Filter":{},"Expiration":{"Days":30}}]}'
fi

# A failed first create leaves the stack in ROLLBACK_COMPLETE, which can't be updated, only deleted.
STATUS=$("${AWS[@]}" cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].StackStatus" --output text 2>/dev/null || echo NONE)
if [[ "$STATUS" == "ROLLBACK_COMPLETE" ]]; then
  echo "Removing failed stack from a previous attempt (it holds no resources)"
  "${AWS[@]}" cloudformation delete-stack --stack-name "$STACK"
  "${AWS[@]}" cloudformation wait stack-delete-complete --stack-name "$STACK"
fi

echo "Building Lambdas"
npm run -s build

echo "Packaging and deploying CloudFormation stack"
"${AWS[@]}" cloudformation package --template-file template.yaml --s3-bucket "$ARTIFACTS" --output-template-file .packaged.yaml >/dev/null
"${AWS[@]}" cloudformation deploy --template-file .packaged.yaml --stack-name "$STACK" \
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND --no-fail-on-empty-changeset \
  --parameter-overrides AlertEmail="$ALERT_EMAIL" EnableCloudFront="${ENABLE_CLOUDFRONT:-false}"

out() { "${AWS[@]}" cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }

echo "Writing frontend config (public values only: URLs and the Cognito app client ID)"
cat > web/.env.production <<ENV
VITE_REGION=$REGION
VITE_API_URL=$(out ApiUrl)
VITE_WS_URL=$(out WebSocketUrl)
VITE_USER_POOL_CLIENT_ID=$(out UserPoolClientId)
ENV
cp web/.env.production web/.env.development.local

WEB_BUCKET=$(out WebBucketName)
if [[ -n "$WEB_BUCKET" && "$WEB_BUCKET" != "None" ]]; then
  echo "Publishing the frontend to S3 + CloudFront"
  (cd web && npm run -s build >/dev/null)
  "${AWS[@]}" s3 sync web/dist "s3://$WEB_BUCKET" --delete --only-show-errors
  "${AWS[@]}" cloudfront create-invalidation --distribution-id "$(out WebDistributionId)" --paths "/*" >/dev/null
  echo "  App:       $(out WebUrl)"
else
  echo "CloudFront disabled: commit web/.env.production and push; GitHub Pages publishes the app."
fi

echo
echo "Done."
echo "  API:       $(out ApiUrl)"
echo "  WebSocket: $(out WebSocketUrl)"
echo "Confirm the SNS subscription email AWS sent to $ALERT_EMAIL so alarms reach you."
