output "droplet_ip" {
  description = "IP address of the created droplet"
  value       = digitalocean_droplet.steel_vault.ipv4_address
}

output "droplet_id" {
  description = "ID of the created droplet"
  value       = digitalocean_droplet.steel_vault.id
}

output "volume_id" {
  description = "ID of the created volume"
  value       = digitalocean_volume.steel_vault_data.id
}

output "spaces_bucket_name" {
  description = "Name of the Spaces bucket"
  value       = local.spaces_bucket_name
}

output "spaces_bucket_domain" {
  description = "Domain name of the Spaces bucket"
  value       = "${local.spaces_bucket_name}.${var.region}.digitaloceanspaces.com"
}

output "domain_name" {
  description = "Domain name"
  value       = var.domain_name
}

output "ssh_connection_command" {
  description = "SSH command to connect to the droplet"
  value       = "ssh root@${digitalocean_droplet.steel_vault.ipv4_address}"
}

output "ssl_certificate_id" {
  description = "ID of the existing SSL certificate"
  value       = data.digitalocean_certificate.existing_ssl_cert.id
}

output "ssl_certificate_name" {
  description = "Name of the existing SSL certificate"
  value       = data.digitalocean_certificate.existing_ssl_cert.name
}

output "project_id" {
  description = "ID of the existing DigitalOcean project"
  value       = data.digitalocean_project.steel_vault.id
}

output "project_name" {
  description = "Name of the existing DigitalOcean project"
  value       = data.digitalocean_project.steel_vault.name
}

output "vpc_id" {
  description = "ID of the existing VPC"
  value       = data.digitalocean_vpc.steel_vault.id
}

output "domain_id" {
  description = "ID of the existing domain"
  value       = data.digitalocean_domain.steel_vault.id
}

# Note: Firewall outputs removed because DigitalOcean provider
# requires firewall_id (not name) to reference existing firewalls