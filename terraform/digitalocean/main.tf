# Create or use existing DigitalOcean project
resource "digitalocean_project" "steel_vault" {
  name        = var.project_name
  description = "Steel Vault Production Infrastructure"
  purpose     = "Web Application"
  environment = "Production"
  
  lifecycle {
    ignore_changes = [name, is_default]
  }
}

# Use existing SSH key (removed auto-generation)
# SSH key 'steelvault' with fingerprint df:48:14:8b:e1:12:c0:7d:b9:09:fb:fd:54:ea:d7:3e

# Create VPC for better security
resource "digitalocean_vpc" "steel_vault" {
  name     = "${var.project_name}-vpc"
  region   = var.region
  ip_range = "10.10.10.0/24"
}

# Create a volume for persistent data storage
resource "digitalocean_volume" "steel_vault_data" {
  region                   = var.region
  name                     = "${var.project_name}-data"
  size                     = var.volume_size
  initial_filesystem_type  = "ext4"
  description              = "Volume for Steel Vault persistent data"
  tags                     = var.tags
}

# Create the main droplet
resource "digitalocean_droplet" "steel_vault" {
  image    = var.droplet_image
  name     = "${var.project_name}-prod"
  region   = var.region
  size     = var.droplet_size
  vpc_uuid = digitalocean_vpc.steel_vault.id
  
  ssh_keys = [data.digitalocean_ssh_key.existing_steelvault.fingerprint]
  tags     = var.tags
  
  user_data = templatefile("${path.module}/user_data.sh", {
    volume_name = digitalocean_volume.steel_vault_data.name
    github_token = var.github_token
  })
  
  depends_on = [digitalocean_volume.steel_vault_data]
}

# Attach volume to droplet
resource "digitalocean_volume_attachment" "steel_vault_data" {
  droplet_id = digitalocean_droplet.steel_vault.id
  volume_id  = digitalocean_volume.steel_vault_data.id
}

data "external" "bucket_exists" {
  # Call the script with the shell interpreter to avoid permission/executable-bit issues
  program = ["bash", "${path.module}/check_bucket_exists.sh", var.bucket_name, var.region]
}

resource "digitalocean_spaces_bucket" "steel_vault" {
  count  = data.external.bucket_exists.result.exists == "true" ? 0 : 1

  name   = var.bucket_name
  region = var.region

  lifecycle_rule {
    id      = "cleanup-incomplete-uploads"
    enabled = true

    abort_incomplete_multipart_upload_days = 7
  }

  lifecycle {
    ignore_changes = [name, region]
  }
}

# Configure CORS for the bucket (only if bucket is created)
resource "digitalocean_spaces_bucket_cors_configuration" "steel_vault" {
  count   = data.external.bucket_exists.result.exists == "true" ? 0 : 1
  bucket  = digitalocean_spaces_bucket.steel_vault[0].name
  region  = var.region

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "HEAD", "POST", "PUT", "DELETE"]
    allowed_origins = ["*"]
    max_age_seconds = 3000
  }
}

# If the bucket already exists, expose its name via a local to keep references consistent.
locals {
  spaces_bucket_name = data.external.bucket_exists.result.exists == "true" ? var.bucket_name : digitalocean_spaces_bucket.steel_vault[0].name
}

# Create domain
resource "digitalocean_domain" "steel_vault" {
  name       = var.domain_name
  ip_address = digitalocean_droplet.steel_vault.ipv4_address
  
  lifecycle {
    ignore_changes = [name]
  }
}

# Create DNS records
resource "digitalocean_record" "root" {
  domain = var.domain_name
  type   = "A"
  name   = "@"
  value  = digitalocean_droplet.steel_vault.ipv4_address
  ttl    = 300
  
  depends_on = [digitalocean_domain.steel_vault]
}

resource "digitalocean_record" "www" {
  domain = var.domain_name
  type   = "A" 
  name   = "www"
  value  = digitalocean_droplet.steel_vault.ipv4_address
  ttl    = 300
  
  depends_on = [digitalocean_domain.steel_vault]
}

# Create firewall rules
resource "digitalocean_firewall" "steel_vault" {
  name = "${var.project_name}-firewall"
  
  droplet_ids = [digitalocean_droplet.steel_vault.id]
  
  # SSH access
  inbound_rule {
    protocol         = "tcp"
    port_range       = "22"
    source_addresses = ["0.0.0.0/0", "::/0"]
  }
  
  # HTTP traffic
  inbound_rule {
    protocol         = "tcp"
    port_range       = "80"
    source_addresses = ["0.0.0.0/0", "::/0"]
  }
  
  # HTTPS traffic
  inbound_rule {
    protocol         = "tcp"
    port_range       = "443"
    source_addresses = ["0.0.0.0/0", "::/0"]
  }
  
  # Allow all outbound traffic
  outbound_rule {
    protocol              = "tcp"
    port_range            = "all"
    destination_addresses = ["0.0.0.0/0", "::/0"]
  }
  
  outbound_rule {
    protocol              = "udp"
    port_range            = "all"
    destination_addresses = ["0.0.0.0/0", "::/0"]
  }
}

# Add resources to project
resource "digitalocean_project_resources" "steel_vault" {
  project = digitalocean_project.steel_vault.id
  resources = [
    digitalocean_droplet.steel_vault.urn,
    digitalocean_volume.steel_vault_data.urn,
    digitalocean_domain.steel_vault.urn,
  ]
  
  depends_on = [
    digitalocean_droplet.steel_vault,
    digitalocean_volume.steel_vault_data,
    digitalocean_domain.steel_vault
  ]
}