variable "do_token" {
  description = "DigitalOcean API Token"
  type        = string
  sensitive   = true
}

variable "region" {
  description = "DigitalOcean region"
  type        = string
  default     = "blr1"
}

variable "domain_name" {
  description = "Domain name for the application"
  type        = string
  default     = "steel-vault.com"
}

variable "bucket_name" {
  description = "DigitalOcean Spaces bucket name"
  type        = string
  default     = "steelvault-bucket"
}

variable "droplet_size" {
  description = "Size of the droplet"
  type        = string
  default     = "s-2vcpu-4gb"
}

variable "droplet_image" {
  description = "Droplet image"
  type        = string
  default     = "docker-20-04"
}

variable "volume_size" {
  description = "Size of the block storage volume in GB"
  type        = number
  default     = 50
}

variable "ssh_key_name" {
  description = "Name of the SSH key to use for the droplet"
  type        = string
  default     = "steel-vault-key"
}

variable "project_name" {
  description = "Name of the DigitalOcean project"
  type        = string
  default     = "first-project"
}

variable "tags" {
  description = "Tags to apply to resources"
  type        = list(string)
  default     = ["steel-vault", "production", "terraform"]
}

variable "do_access_key" {
  description = "DigitalOcean Spaces access key"
  type        = string
  sensitive   = true
}

variable "do_secret_key" {
  description = "DigitalOcean Spaces secret key"
  type        = string
  sensitive   = true
}

variable "github_token" {
  description = "GitHub personal access token for container registry authentication"
  type        = string
  sensitive   = true
}