# Data sources for existing resources

# Use existing SSH key
data "digitalocean_ssh_key" "existing_steelvault" {
  fingerprint = "df:48:14:8b:e1:12:c0:7d:b9:09:fb:fd:54:ea:d7:3e"
}

# Use existing SSL certificate
data "digitalocean_certificate" "existing_ssl_cert" {
  name = "steel-vault-certificate-v1"
}