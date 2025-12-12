# Data sources for existing resources

# Use existing SSH key
data "digitalocean_ssh_key" "existing_steelvault" {
  name = "steelvault"
}

# Use existing SSL certificate
data "digitalocean_certificate" "existing_ssl_cert" {
  name = "steel-vault-certificate-v1"
}