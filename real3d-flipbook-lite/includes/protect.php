<?php
if (!defined('ABSPATH')) {
	exit;
}

function r3d_can_read($flipbook, $user_id = null)
{
	if (!is_array($flipbook) || empty($flipbook['protect'])) {
		return true;
	}

	if (null === $user_id) {
		$user_id = get_current_user_id();
	}
	$user_id = (int) $user_id;

	if (!$user_id) {
		return false;
	}

	if (!empty($flipbook['post_id']) && user_can($user_id, 'edit_post', (int) $flipbook['post_id'])) {
		return true;
	}

	$rule = (string) $flipbook['protect'];
	$allowed = false;

	if ('logged_in' === $rule) {
		$allowed = true;
	} elseif (0 === strpos($rule, 'role:')) {
		$user = get_userdata($user_id);
		$allowed = $user && in_array(substr($rule, 5), (array) $user->roles, true);
	}

	$flipbook_id = isset($flipbook['id']) ? (int) $flipbook['id'] : 0;

	return (bool) apply_filters('r3d_can_read', $allowed, $flipbook_id, $user_id);
}

function r3d_book_dir($id)
{
	$book = get_option('real3dflipbook_' . (int) $id);
	if (is_array($book) && !empty($book['protect'])) {
		$dir = R3D_Protect::book_dir((int) $id, true);
		if ($dir) {
			return $dir;
		}
	}
	return R3D_Protect::public_dir((int) $id);
}

function r3d_book_url($id)
{
	$book = get_option('real3dflipbook_' . (int) $id);
	if (is_array($book) && !empty($book['protect']) && R3D_Protect::book_dir((int) $id)) {
		return R3D_Protect::url_prefix((int) $id);
	}
	return R3D_Protect::public_url((int) $id);
}

class R3D_Protect
{
	const PAGE_FIELDS = array('src', 'thumb', 'json', 'srcSmall', 'srcLarge');
	const EXTENSIONS = array('jpg', 'jpeg', 'png', 'webp', 'json', 'pdf', 'zip');

	private static $notices = array();

	public static function init()
	{
		add_action('init', array(__CLASS__, 'maybe_serve'), 20);
	}

	public static function rules()
	{
		$rules = array(
			'logged_in' => __('Logged-in users', 'real3d-flipbook-lite'),
		);

		foreach (wp_roles()->roles as $key => $role) {
			$rules['role:' . $key] = sprintf(
				/* translators: %s: user role name */
				__('Role: %s', 'real3d-flipbook-lite'),
				translate_user_role($role['name'])
			);
		}

		$rules['woo'] = __('WooCommerce buyers', 'real3d-flipbook-lite');

		return $rules;
	}

	public static function sanitize_rule($rule)
	{
		$rule = is_string($rule) ? $rule : '';
		return ('' !== $rule && array_key_exists($rule, self::rules())) ? $rule : '';
	}

	private static function root_dir()
	{
		$uploads = wp_upload_dir();
		return trailingslashit($uploads['basedir']) . 'real3d-flipbook/';
	}

	public static function public_dir($id)
	{
		return self::root_dir() . 'flipbook_' . (int) $id . '/';
	}

	public static function public_url($id)
	{
		$uploads = wp_upload_dir();
		return trailingslashit($uploads['baseurl']) . 'real3d-flipbook/flipbook_' . (int) $id . '/';
	}

	public static function url_prefix($id)
	{
		return admin_url('admin-ajax.php', 'relative') . '?action=r3d_file&f=' . (int) $id . '/';
	}

	private static function protected_root($create = false)
	{
		$root = self::root_dir() . 'protected/';

		if ($create && !is_dir($root)) {
			if (!wp_mkdir_p($root)) {
				return '';
			}
		}

		if ($create) {
			if (!file_exists($root . '.htaccess')) {
				@file_put_contents(
					$root . '.htaccess',
					"<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder deny,allow\nDeny from all\n</IfModule>\n<IfModule mod_rewrite.c>\nRewriteEngine On\nRewriteRule .* - [F,L]\n</IfModule>\n"
				);
			}
			if (!file_exists($root . 'index.php')) {
				@file_put_contents($root . 'index.php', "<?php\n");
			}
			if (!file_exists($root . 'index.html')) {
				@file_put_contents($root . 'index.html', '');
			}
		}

		return is_dir($root) ? $root : '';
	}

	public static function book_dir($id, $create = false)
	{
		$id = (int) $id;
		if (!$id) {
			return '';
		}

		$root = self::protected_root($create);
		if (!$root) {
			return '';
		}

		$found = glob($root . $id . '_*', GLOB_ONLYDIR);
		if ($found) {
			return trailingslashit($found[0]);
		}

		if (!$create) {
			return '';
		}

		$dir = $root . $id . '_' . wp_generate_password(20, false) . '/';
		if (!wp_mkdir_p($dir)) {
			return '';
		}
		@file_put_contents($dir . 'index.php', "<?php\n");
		@file_put_contents($dir . 'index.html', '');

		return $dir;
	}

	public static function file_from_url($url, $id)
	{
		if (!is_string($url) || '' === $url) {
			return '';
		}

		$id = (int) $id;
		$prefix = self::url_prefix($id);

		if (0 === strpos($url, $prefix)) {
			$file = rawurldecode(substr($url, strlen($prefix)));
			return self::valid_name($file) ? $file : '';
		}

		$path = wp_parse_url($url, PHP_URL_PATH);
		if (is_string($path) && preg_match('#/real3d-flipbook/flipbook_' . $id . '/([^/]+)$#', $path, $m)) {
			$file = rawurldecode($m[1]);
			return self::valid_name($file) ? $file : '';
		}

		return '';
	}

	public static function valid_name($file)
	{
		if (!is_string($file) || !preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]*$/', $file)) {
			return false;
		}
		return in_array(strtolower(pathinfo($file, PATHINFO_EXTENSION)), self::EXTENSIONS, true);
	}

	private static function file_fields(array $flipbook)
	{
		$fields = array();

		foreach (array('pdfUrl', 'printPdfUrl') as $key) {
			if (!empty($flipbook[$key]) && is_string($flipbook[$key])) {
				$fields[] = array($key);
			}
		}
		if (!empty($flipbook['mobile']['pdfUrl']) && is_string($flipbook['mobile']['pdfUrl'])) {
			$fields[] = array('mobile', 'pdfUrl');
		}
		foreach (array('btnDownloadPdf', 'btnDownloadPages') as $key) {
			if (!empty($flipbook[$key]['url']) && is_string($flipbook[$key]['url'])) {
				$fields[] = array($key, 'url');
			}
		}

		return $fields;
	}

	private static function get_field(array $flipbook, array $path)
	{
		return 1 === count($path) ? $flipbook[$path[0]] : $flipbook[$path[0]][$path[1]];
	}

	private static function set_field(array &$flipbook, array $path, $value)
	{
		if (1 === count($path)) {
			$flipbook[$path[0]] = $value;
		} else {
			$flipbook[$path[0]][$path[1]] = $value;
		}
	}

	public static function referenced_files(array $flipbook, $id, $pages = null)
	{
		$files = array();
		$only_pages = null !== $pages;
		if (!$only_pages) {
			$pages = isset($flipbook['pages']) ? $flipbook['pages'] : array();
		}

		if (is_array($pages)) {
			foreach ($pages as $page) {
				if (!is_array($page)) {
					continue;
				}
				foreach (self::PAGE_FIELDS as $key) {
					if (!empty($page[$key])) {
						$file = self::file_from_url($page[$key], $id);
						if ($file) {
							$files[$file] = true;
						}
					}
				}
			}
		}

		if (!$only_pages) {
			foreach (self::file_fields($flipbook) as $path) {
				$file = self::file_from_url(self::get_field($flipbook, $path), $id);
				if ($file) {
					$files[$file] = true;
				}
			}
		}

		return $files;
	}

	private static function other_books_using($needle, $id)
	{
		global $wpdb;

		$rows = $wpdb->get_results($wpdb->prepare(
			"SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE %s AND option_value LIKE %s",
			$wpdb->esc_like('real3dflipbook_') . '%',
			'%' . $wpdb->esc_like($needle) . '%'
		));

		$ids = array();
		foreach ((array) $rows as $row) {
			$other = substr($row->option_name, strlen('real3dflipbook_'));
			if (!ctype_digit($other) || (int) $other === (int) $id) {
				continue;
			}
			$ids[] = (int) $other;
		}

		return $ids;
	}

	private static function books_sharing_pages($id)
	{
		$shared = array();
		$needle = '/flipbook_' . (int) $id . '/';

		foreach (self::other_books_using($needle, $id) as $other_id) {
			$other = get_option('real3dflipbook_' . $other_id);
			if (!is_array($other) || empty($other['pages']) || !is_array($other['pages'])) {
				continue;
			}
			foreach ($other['pages'] as $page) {
				if (!is_array($page)) {
					continue;
				}
				foreach (self::PAGE_FIELDS as $key) {
					if (!empty($page[$key]) && is_string($page[$key]) && false !== strpos($page[$key], $needle)) {
						$shared[$other_id] = isset($other['name']) ? $other['name'] : (string) $other_id;
						continue 3;
					}
				}
			}
		}

		return $shared;
	}

	private static function notice($text)
	{
		self::$notices[] = $text;
	}

	private static function move($from, $to)
	{
		if (@rename($from, $to)) {
			return true;
		}
		if (@copy($from, $to)) {
			@unlink($from);
			return true;
		}
		return false;
	}

	private static function cover_file(array $flipbook, $id)
	{
		if (empty($flipbook['lightboxThumbnailUrl']) || !is_string($flipbook['lightboxThumbnailUrl'])) {
			return '';
		}
		$path = wp_parse_url($flipbook['lightboxThumbnailUrl'], PHP_URL_PATH);
		if (is_string($path) && preg_match('#/real3d-flipbook/flipbook_' . (int) $id . '/([^/]+)$#', $path, $m)) {
			return rawurldecode($m[1]);
		}
		return '';
	}

	public static function on_save(array $flipbook, $old, $post_id)
	{
		self::$notices = array();
		$id = isset($flipbook['id']) ? (int) $flipbook['id'] : 0;
		if (!$id) {
			return $flipbook;
		}

		$flipbook['protect'] = self::sanitize_rule(isset($flipbook['protect']) ? $flipbook['protect'] : '');

		if ($flipbook['protect']) {
			$flipbook = self::protect($flipbook, $id);
		} elseif (self::book_dir($id)) {
			$flipbook = self::unprotect($flipbook, $id, is_array($old) && !empty($old['protect']) ? self::sanitize_rule($old['protect']) : 'logged_in');
		}

		if (self::$notices) {
			set_transient('r3d_protect_notice_' . (int) $post_id, self::$notices, HOUR_IN_SECONDS);
		} else {
			delete_transient('r3d_protect_notice_' . (int) $post_id);
		}

		return $flipbook;
	}

	private static function protect(array $flipbook, $id)
	{
		$shared = self::books_sharing_pages($id);
		if ($shared) {
			$flipbook['protect'] = '';
			self::notice(sprintf(
				/* translators: %s: flipbook names */
				__('Not protected: %s uses the same page files. Convert its PDF again, then save this flipbook.', 'real3d-flipbook-lite'),
				implode(', ', $shared)
			));
			return $flipbook;
		}

		if (isset($flipbook['pages']) && is_array($flipbook['pages'])) {
			foreach ($flipbook['pages'] as $page) {
				foreach (self::PAGE_FIELDS as $key) {
					if (!empty($page[$key]) && is_string($page[$key]) && preg_match('#/real3d-flipbook/flipbook_(\d+)/#', $page[$key], $m) && (int) $m[1] !== $id) {
						$flipbook['protect'] = '';
						self::notice(__('Not protected: this flipbook uses the page files of another flipbook. Convert its PDF again, then save.', 'real3d-flipbook-lite'));
						return $flipbook;
					}
				}
			}
		}

		$dir = self::book_dir($id, true);
		if (!$dir) {
			self::notice(__('Not protected: the uploads folder is not writable.', 'real3d-flipbook-lite'));
			return $flipbook;
		}

		$public = self::public_dir($id);

		$cover_url = isset($flipbook['lightboxThumbnailUrl']) && is_string($flipbook['lightboxThumbnailUrl']) ? $flipbook['lightboxThumbnailUrl'] : '';
		if (0 === strpos($cover_url, self::url_prefix($id))) {
			$cover_name = self::file_from_url($cover_url, $id);
			if ($cover_name && preg_match('/\.(jpe?g|png|webp)$/i', $cover_name) && file_exists($dir . $cover_name) && wp_mkdir_p($public) && @copy($dir . $cover_name, $public . $cover_name)) {
				$flipbook['lightboxThumbnailUrl'] = self::public_url($id) . rawurlencode($cover_name);
			}
		}

		$cover = self::cover_file($flipbook, $id);
		$referenced = self::referenced_files($flipbook, $id);
		$failed = 0;
		$library_pages = 0;

		if (is_dir($public)) {
			foreach ((array) glob($public . '*') as $path) {
				$file = basename($path);
				if (!is_file($path) || !self::valid_name($file)) {
					continue;
				}
				if (0 === strpos($file, 'thumbnail') || $file === $cover) {
					if (isset($referenced[$file]) && !file_exists($dir . $file)) {
						@copy($path, $dir . $file);
					}
					continue;
				}
				if (!self::move($path, $dir . $file)) {
					$failed++;
				}
			}
		}

		$flipbook = self::protect_linked_files($flipbook, $id, $dir);

		if (isset($flipbook['pages']) && is_array($flipbook['pages'])) {
			foreach ($flipbook['pages'] as $i => $page) {
				if (!is_array($page)) {
					continue;
				}
				foreach (self::PAGE_FIELDS as $key) {
					if (empty($page[$key]) || !is_string($page[$key])) {
						continue;
					}
					$file = self::file_from_url($page[$key], $id);
					if (0 === strpos($page[$key], self::url_prefix($id))) {
						continue;
					}
					if ($file && file_exists($dir . $file)) {
						$flipbook['pages'][$i][$key] = self::url_prefix($id) . rawurlencode($file);
					} elseif ($file) {
						$failed++;
					} elseif (0 !== strpos($page[$key], 'data:')) {
						$library_pages++;
					}
				}
			}
		}

		$keep = self::referenced_files($flipbook, $id);
		foreach ((array) glob($dir . '*.pdf') as $path) {
			if (!isset($keep[basename($path)])) {
				@unlink($path);
			}
		}

		if ($library_pages) {
			self::notice(__('Pages added from the Media Library one by one stay public. Only pages made by PDF Tools are protected.', 'real3d-flipbook-lite'));
		}

		if ($failed) {
			self::notice(sprintf(
				/* translators: %d: number of files */
				_n('%d file is not protected.', '%d files are not protected.', $failed, 'real3d-flipbook-lite'),
				$failed
			));
		}

		return $flipbook;
	}

	private static function protect_linked_files(array $flipbook, $id, $dir)
	{
		$prefix = self::url_prefix($id);
		$copied = array();

		foreach (self::file_fields($flipbook) as $path) {
			$url = self::get_field($flipbook, $path);

			if (0 === strpos($url, $prefix)) {
				continue;
			}

			if (isset($copied[$url])) {
				self::set_field($flipbook, $path, $prefix . rawurlencode($copied[$url]['name']));
				continue;
			}

			$file = self::file_from_url($url, $id);
			if ($file && file_exists($dir . $file)) {
				self::set_field($flipbook, $path, $prefix . rawurlencode($file));
				continue;
			}

			$attachment_id = attachment_url_to_postid($url);
			$source = $attachment_id ? get_attached_file($attachment_id) : '';
			if (!$source || !is_file($source)) {
				self::notice(sprintf(
					/* translators: %s: file URL */
					__('This file is not in the Media Library and is not protected: %s', 'real3d-flipbook-lite'),
					$url
				));
				continue;
			}

			$name = preg_replace('/[^A-Za-z0-9._-]+/', '-', basename($source));
			$name = ltrim($name, '._-');
			if (!self::valid_name($name)) {
				self::notice(sprintf(
					/* translators: %s: file URL */
					__('This file type can not be protected: %s', 'real3d-flipbook-lite'),
					$url
				));
				continue;
			}
			$name = wp_unique_filename($dir, $name);

			if (!@copy($source, $dir . $name)) {
				self::notice(sprintf(
					/* translators: %s: file URL */
					__('This file could not be copied and is not protected: %s', 'real3d-flipbook-lite'),
					$url
				));
				continue;
			}

			self::set_field($flipbook, $path, $prefix . rawurlencode($name));
			$copied[$url] = array('name' => $name, 'attachment' => $attachment_id, 'source' => $source);
		}

		foreach ($copied as $url => $copy) {
			$attachment_id = $copy['attachment'];
			$source = $copy['source'];
			$uploads = wp_upload_dir();
			$relative = ltrim(str_replace(wp_normalize_path($uploads['basedir']), '', wp_normalize_path($source)), '/');
			$others = self::other_books_using($relative, $id);

			if (!$others && current_user_can('delete_post', $attachment_id)) {
				wp_delete_attachment($attachment_id, true);
			} elseif ($others) {
				$names = array();
				foreach ($others as $other_id) {
					$other = get_option('real3dflipbook_' . $other_id);
					$names[] = is_array($other) && isset($other['name']) ? $other['name'] : (string) $other_id;
				}
				self::notice(sprintf(
					/* translators: 1: file name, 2: flipbook names */
					__('%1$s stays in the Media Library because %2$s uses it too.', 'real3d-flipbook-lite'),
					basename($source),
					implode(', ', $names)
				));
			} else {
				self::notice(sprintf(
					/* translators: %s: file name */
					__('%s was copied to protected storage but stays in the Media Library. Delete it there.', 'real3d-flipbook-lite'),
					basename($source)
				));
			}
		}

		return $flipbook;
	}

	private static function unprotect(array $flipbook, $id, $old_rule)
	{
		$dir = self::book_dir($id);
		$public = self::public_dir($id);

		if (!wp_mkdir_p($public)) {
			$flipbook['protect'] = $old_rule;
			self::notice(__('Still protected: the uploads folder is not writable.', 'real3d-flipbook-lite'));
			return $flipbook;
		}

		foreach ((array) glob($dir . '*') as $path) {
			$file = basename($path);
			if (!is_file($path) || in_array($file, array('index.php', 'index.html'), true)) {
				continue;
			}
			if (file_exists($public . $file) && (0 === strpos($file, 'thumbnail') || $file === self::cover_file($flipbook, $id))) {
				@unlink($path);
				continue;
			}
			self::move($path, $public . $file);
		}

		$prefix = self::url_prefix($id);
		$base = self::public_url($id);

		if (isset($flipbook['pages']) && is_array($flipbook['pages'])) {
			foreach ($flipbook['pages'] as $i => $page) {
				if (!is_array($page)) {
					continue;
				}
				foreach (self::PAGE_FIELDS as $key) {
					if (!empty($page[$key]) && is_string($page[$key]) && 0 === strpos($page[$key], $prefix)) {
						$file = self::file_from_url($page[$key], $id);
						if ($file && file_exists($public . $file)) {
							$flipbook['pages'][$i][$key] = $base . rawurlencode($file);
						}
					}
				}
			}
		}

		foreach (self::file_fields($flipbook) as $path) {
			$url = self::get_field($flipbook, $path);
			if (0 === strpos($url, $prefix)) {
				$file = self::file_from_url($url, $id);
				if ($file && file_exists($public . $file)) {
					self::set_field($flipbook, $path, $base . rawurlencode($file));
				}
			}
		}

		$left = array_filter((array) glob($dir . '*'), function ($path) {
			return is_file($path) && !in_array(basename($path), array('index.php', 'index.html'), true);
		});

		if ($left) {
			$flipbook['protect'] = $old_rule;
			self::notice(__('Still protected: some files could not be moved back.', 'real3d-flipbook-lite'));
			return $flipbook;
		}

		@unlink($dir . 'index.php');
		@unlink($dir . 'index.html');
		@rmdir($dir);

		return $flipbook;
	}

	// Duplicate of a protected book: copy its protected files into the new book's own folder
	// and point the copy's URLs there. Returns the updated flipbook, or null when the files
	// cannot be copied (the caller then drops them).
	public static function copy_book_files(array $flipbook, $old_id, $new_id)
	{
		$old_id = (int) $old_id;
		$new_id = (int) $new_id;
		$src = self::book_dir($old_id);
		if (!$old_id || !$new_id || !$src) {
			return null;
		}
		$dst = self::book_dir($new_id, true);
		if (!$dst) {
			return null;
		}

		foreach (array_keys(self::referenced_files($flipbook, $old_id)) as $file) {
			if (file_exists($src . $file) && !file_exists($dst . $file) && !@copy($src . $file, $dst . $file)) {
				self::delete_book_files($new_id);
				return null;
			}
		}

		$old_prefix = self::url_prefix($old_id);
		$new_prefix = self::url_prefix($new_id);
		$swap = function ($url) use ($old_prefix, $new_prefix) {
			return (is_string($url) && 0 === strpos($url, $old_prefix)) ? $new_prefix . substr($url, strlen($old_prefix)) : $url;
		};

		if (isset($flipbook['pages']) && is_array($flipbook['pages'])) {
			foreach ($flipbook['pages'] as $i => $page) {
				if (!is_array($page)) {
					continue;
				}
				foreach (self::PAGE_FIELDS as $key) {
					if (!empty($page[$key])) {
						$flipbook['pages'][$i][$key] = $swap($page[$key]);
					}
				}
			}
		}
		foreach (self::file_fields($flipbook) as $path) {
			self::set_field($flipbook, $path, $swap(self::get_field($flipbook, $path)));
		}

		return $flipbook;
	}

	public static function delete_book_files($id)
	{
		$dir = self::book_dir($id);
		if (!$dir) {
			return;
		}
		foreach (array_merge((array) glob($dir . '*'), (array) glob($dir . '.*')) as $path) {
			if (is_file($path)) {
				@unlink($path);
			}
		}
		@rmdir($dir);
	}

	public static function status($id, $post_id)
	{
		$lines = array();
		$dir = self::book_dir($id);

		if ($dir) {
			$count = 0;
			foreach ((array) glob($dir . '*') as $path) {
				if (is_file($path) && self::valid_name(basename($path))) {
					$count++;
				}
			}
			$lines[] = sprintf(
				/* translators: %d: number of files */
				_n('%d file in protected storage.', '%d files in protected storage.', $count, 'real3d-flipbook-lite'),
				$count
			);
		}

		$notices = get_transient('r3d_protect_notice_' . (int) $post_id);
		if (is_array($notices)) {
			$lines = array_merge($lines, $notices);
		}

		return $lines;
	}

	public static function preview_pages(array $flipbook, array $global)
	{
		if (!empty($flipbook['pdfUrl']) || empty($flipbook['pages']) || !is_array($flipbook['pages'])) {
			return null;
		}

		$preview = (isset($flipbook['previewPages']) && '' !== $flipbook['previewPages'])
			? $flipbook['previewPages']
			: (isset($global['previewPages']) ? $global['previewPages'] : '');

		if (null === r3d_preview_cut($preview) && null === r3d_preview_unlocked_set($preview)) {
			return null;
		}

		return Real3DFlipbook::lock_preview_pages($flipbook['pages'], $preview, !empty($flipbook['doublePage']), self::locked_placeholder());
	}

	// Neutral image shown for locked pages of protected books, in place of their thumbnails.
	public static function locked_placeholder()
	{
		return plugins_url('assets/images/locked-page.png', dirname(__FILE__));
	}

	public static function lock_box(array $flipbook)
	{
		$html = '<div class="real3dflipbook-locked" style="text-align:center;padding:20px;">';

		if (!empty($flipbook['lightboxThumbnailUrl']) && is_string($flipbook['lightboxThumbnailUrl']) && false === strpos($flipbook['lightboxThumbnailUrl'], 'action=r3d_file')) {
			$html .= '<img src="' . esc_url($flipbook['lightboxThumbnailUrl']) . '" alt="' . esc_attr(isset($flipbook['name']) ? $flipbook['name'] : '') . '" style="max-width:200px;height:auto;display:block;margin:0 auto 12px;">';
		}

		if (is_user_logged_in()) {
			$html .= '<p>' . esc_html__('You do not have access to this flipbook.', 'real3d-flipbook-lite') . '</p>';
		} else {
			$html .= '<p>' . esc_html__('Log in to read this flipbook.', 'real3d-flipbook-lite') . '</p>';
			$html .= '<p><a href="' . esc_url(wp_login_url(get_permalink())) . '">' . esc_html__('Log in', 'real3d-flipbook-lite') . '</a></p>';
		}

		return $html . '</div>';
	}

	private static function refuse($code)
	{
		status_header($code);
		header('Cache-Control: no-store');
		header('X-Robots-Tag: noindex');
		exit;
	}

	public static function maybe_serve()
	{
		if (!wp_doing_ajax() || !isset($_REQUEST['action']) || 'r3d_file' !== $_REQUEST['action']) {
			return;
		}

		$f = isset($_GET['f']) ? wp_unslash($_GET['f']) : '';
		if (!is_string($f) || !preg_match('#^(\d+)/(.+)$#', $f, $m)) {
			self::refuse(404);
		}

		$id = (int) $m[1];
		$file = $m[2];
		$flipbook = get_option('real3dflipbook_' . $id);

		if (!self::valid_name($file) || !is_array($flipbook) || empty($flipbook['protect'])) {
			self::refuse(404);
		}

		$dir = self::book_dir($id);
		$path = $dir ? realpath($dir . $file) : false;
		$root = $dir ? realpath($dir) : false;

		if (!$path || !$root || !is_file($path) || 0 !== strpos(wp_normalize_path($path), trailingslashit(wp_normalize_path($root)))) {
			self::refuse(404);
		}

		$flipbook['id'] = $id;
		$allowed = false;

		$preview = self::preview_pages($flipbook, (array) get_option('real3dflipbook_global', array()));
		if (null !== $preview) {
			$allowed = isset(self::referenced_files($flipbook, $id, $preview)[$file]);
		}

		if (!$allowed && !empty($flipbook['post_id']) && current_user_can('edit_post', (int) $flipbook['post_id'])) {
			$allowed = true;
		}

		if (!$allowed && r3d_can_read($flipbook)) {
			$allowed = isset(self::referenced_files($flipbook, $id)[$file]);
		}

		if (!$allowed) {
			self::refuse(403);
		}

		self::send($path, $file);
	}

	private static function send($path, $file)
	{
		while (ob_get_level()) {
			ob_end_clean();
		}
		@ini_set('zlib.output_compression', 'Off');
		if (function_exists('apache_setenv')) {
			@apache_setenv('no-gzip', '1');
		}
		if (PHP_SESSION_ACTIVE === session_status()) {
			session_write_close();
		}

		$mtime = filemtime($path);

		status_header(200);
		header('Cache-Control: private, no-cache');
		header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $mtime) . ' GMT');
		header('X-Content-Type-Options: nosniff');
		header('X-Robots-Tag: noindex');

		$since = isset($_SERVER['HTTP_IF_MODIFIED_SINCE']) ? strtotime(wp_unslash($_SERVER['HTTP_IF_MODIFIED_SINCE'])) : false;
		if ($since && $since >= $mtime) {
			status_header(304);
			exit;
		}

		$size = filesize($path);
		$from = 0;
		$to = $size - 1;

		header('Content-Type: ' . self::mime($path, $file));
		header('Content-Disposition: inline; filename="' . $file . '"');
		header('Accept-Ranges: bytes');

		$range = isset($_SERVER['HTTP_RANGE']) ? (string) $_SERVER['HTTP_RANGE'] : '';
		if ('' !== $range) {
			if (!preg_match('/^bytes=(\d*)-(\d*)$/', trim($range), $m) || ('' === $m[1] && '' === $m[2])) {
				self::range_refused($size);
			}
			if ('' === $m[1]) {
				$from = max(0, $size - (int) $m[2]);
			} else {
				$from = (int) $m[1];
				$to = '' === $m[2] ? $size - 1 : min((int) $m[2], $size - 1);
			}
			if ($from > $to || $from >= $size) {
				self::range_refused($size);
			}
			status_header(206);
			header('Content-Range: bytes ' . $from . '-' . $to . '/' . $size);
		}

		header('Content-Length: ' . ($to - $from + 1));

		$handle = fopen($path, 'rb');
		if (!$handle) {
			exit;
		}
		fseek($handle, $from);
		$left = $to - $from + 1;
		while ($left > 0 && !feof($handle) && !connection_aborted()) {
			$chunk = fread($handle, min(1048576, $left));
			if (false === $chunk || '' === $chunk) {
				break;
			}
			echo $chunk;
			flush();
			$left -= strlen($chunk);
		}
		fclose($handle);
		exit;
	}

	private static function range_refused($size)
	{
		status_header(416);
		header('Content-Range: bytes */' . $size);
		header('Content-Length: 0');
		exit;
	}

	private static function mime($path, $file)
	{
		$head = (string) @file_get_contents($path, false, null, 0, 16);

		if (0 === strpos($head, "\xFF\xD8\xFF")) {
			return 'image/jpeg';
		}
		if (0 === strpos($head, "\x89PNG")) {
			return 'image/png';
		}
		if (0 === strpos($head, 'RIFF') && 'WEBP' === substr($head, 8, 4)) {
			return 'image/webp';
		}
		if (0 === strpos($head, '%PDF')) {
			return 'application/pdf';
		}
		if ('json' === strtolower(pathinfo($file, PATHINFO_EXTENSION))) {
			return 'application/json';
		}
		return 'application/octet-stream';
	}
}

R3D_Protect::init();
