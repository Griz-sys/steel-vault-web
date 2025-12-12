# Data sources for existing resources

# Use existing SSH key
data "digitalocean_ssh_key" "existing_steelvault" {
  name = "steel-vault-key"
}

# Use existing SSL certificate
data "digitalocean_certificate" "existing_ssl_cert" {
  name = "steel-vault-certificate-v1"
}

# Use existing project
data "digitalocean_project" "steel_vault" {
  name = var.project_name
}

# Use existing VPC
data "digitalocean_vpc" "steel_vault" {
  name = "${var.project_name}-vpc"
}

# Use existing domain
data "digitalocean_domain" "steel_vault" {
  name = var.domain_name
}

# Note: Firewall data source removed because DigitalOcean provider
# requires firewall_id (not name) to reference existing firewalls