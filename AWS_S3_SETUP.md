# AWS S3 Environment Setup

## Quick Start

Add these to your `.env` file:

```bash
# AWS S3 Configuration (REQUIRED)
AWS_ACCESS_KEY_ID=your_access_key_here
AWS_SECRET_ACCESS_KEY=your_secret_key_here
AWS_REGION=us-east-1
AWS_S3_BUCKET=your-bucket-name

# Signed URL Configuration (OPTIONAL)
SIGNED_URL_EXP_MIN=4320  # Default: 3 days (4320 minutes)
```

## AWS IAM Policy

Your IAM user/role needs these S3 permissions:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:DeleteObject",
        "s3:HeadObject",
        "s3:ListBucket"
      ],
      "Resource": [
        "arn:aws:s3:::your-bucket-name/*",
        "arn:aws:s3:::your-bucket-name"
      ]
    }
  ]
}
```

## Bucket CORS Configuration

Add this CORS policy to your S3 bucket:

```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["GET", "PUT", "POST", "DELETE", "HEAD"],
    "AllowedOrigins": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

## Testing Credentials

```bash
# PowerShell
$env:AWS_ACCESS_KEY_ID='your_key'
$env:AWS_SECRET_ACCESS_KEY='your_secret'
$env:AWS_REGION='us-east-1'
$env:AWS_S3_BUCKET='your-bucket'

npm run dev
```

## Verifying Connection

Create `test-s3.js`:

```javascript
const { S3Client, ListBucketsCommand } = require("@aws-sdk/client-s3");

const client = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

async function test() {
  try {
    const command = new ListBucketsCommand({});
    const response = await client.send(command);
    console.log("✅ S3 connection successful!");
    console.log(
      "Buckets:",
      response.Buckets.map((b) => b.Name)
    );
  } catch (error) {
    console.error("❌ S3 connection failed:", error.message);
  }
}

test();
```

Run: `node test-s3.js`

## Common Issues

### 1. "Access Denied"

- Check IAM permissions
- Verify bucket exists
- Confirm region is correct

### 2. "Invalid Credentials"

- Check `AWS_ACCESS_KEY_ID` has no spaces
- Check `AWS_SECRET_ACCESS_KEY` is correct
- Verify credentials are active in AWS Console

### 3. "Bucket Not Found"

- Confirm `AWS_S3_BUCKET` name is correct
- Check bucket is in same region as `AWS_REGION`
- Verify bucket exists in AWS Console

### 4. CORS Errors

- Add CORS policy to bucket (see above)
- Check browser console for specific CORS errors
- Ensure `AllowedOrigins` includes your domain

## Production Checklist

- [ ] Create dedicated IAM user for production
- [ ] Use environment-specific buckets (staging/prod)
- [ ] Enable S3 bucket versioning
- [ ] Set up bucket lifecycle policies
- [ ] Enable CloudWatch logging
- [ ] Configure bucket encryption (AES-256 or KMS)
- [ ] Set up AWS CloudTrail for audit logs
- [ ] Configure bucket policies for least privilege
- [ ] Test failover procedures
- [ ] Document backup/restore process

## Security Best Practices

1. **Never commit credentials to git**
2. **Use IAM roles on EC2/ECS** (no credentials needed)
3. **Rotate access keys every 90 days**
4. **Enable MFA for IAM users**
5. **Use S3 bucket policies** to restrict access
6. **Enable S3 access logging**
7. **Use VPC endpoints** for private access (optional)

## Monitoring

Add CloudWatch alarms for:

- High error rates (4xx, 5xx)
- Unusual upload volumes
- Large file transfers
- Failed authentication attempts

## Cost Optimization

- Enable **S3 Intelligent-Tiering** for infrequently accessed files
- Set up **lifecycle policies** to move old files to Glacier
- Use **S3 Storage Lens** for usage insights
- Monitor **data transfer costs** (egress)

---

**Need Help?**

- AWS Support: https://console.aws.amazon.com/support/
- S3 Docs: https://docs.aws.amazon.com/s3/
- IAM Docs: https://docs.aws.amazon.com/iam/
