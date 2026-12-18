<?php
if (!defined('ABSPATH')) {
	exit;
}

class R3D_Post_Type
{

	public static $instance;

	public $main;

	public function __construct()
	{

		$this->main = Real3DFlipbook::get_instance();

		$real3dflipbook_global = $this->main->getFlipbookGlobal();

		$rewriteSlug = 'flipbook';

		if (!empty($real3dflipbook_global["slug"])) {
			$rewriteSlug = sanitize_title($real3dflipbook_global["slug"]);
		}

		register_post_type('r3d', array(
			'labels'             => array(
				'name'               => esc_html__('Real3D Flipbook', 'real3d-flipbook-lite'),
				'singular_name'      => esc_html__('Real3D Flipbook', 'real3d-flipbook-lite'),
				'menu_name'          => esc_html__('Real3D Flipbook', 'real3d-flipbook-lite'),
				'name_admin_bar'     => esc_html__('Real3D Flipbook', 'real3d-flipbook-lite'),
				'add_new'            => esc_html__('Add New', 'real3d-flipbook-lite'),
				'add_new_item'       => esc_html__('Add New Flipbook', 'real3d-flipbook-lite'),
				'new_item'           => esc_html__('New Book', 'real3d-flipbook-lite'),
				'edit_item'          => esc_html__('Edit Book', 'real3d-flipbook-lite'),
				'view_item'          => esc_html__('View Book', 'real3d-flipbook-lite'),
				'all_items'          => esc_html__('Flipbooks', 'real3d-flipbook-lite'),
				'search_items'       => esc_html__('Search', 'real3d-flipbook-lite'),
				'parent_item_colon'  => esc_html__('Parent Book:', 'real3d-flipbook-lite'),
				'not_found'          => esc_html__('Flipbook Not found.', 'real3d-flipbook-lite'),
				'not_found_in_trash' => esc_html__('Flipbook Not found in Trash.', 'real3d-flipbook-lite')
			),
			'description'        => esc_html__('Description.', 'real3d-flipbook-lite'),
			'public'             => true,
			'publicly_queryable' => true,
			'show_ui'            => true,
			'show_in_menu'       => false,
			'query_var'          => true,
			'rewrite'            => array(
				'slug' => $rewriteSlug,
				'with_front' => false
			),
			'capability_type'    => 'post',
			'has_archive'        => true,
			'hierarchical'       => false,
			'menu_position'      => 81,
			'menu_icon'          => 'dashicons-book',
			'supports'           => array('title', 'thumbnail', 'slug', 'author'),
			'exclude_from_search' => true
		));

		if (get_option('r3d_flush_rewrite_rules')) {
			flush_rewrite_rules();
			update_option('r3d_flush_rewrite_rules', false);
		}


		register_taxonomy('r3d_category', 'r3d', array(
			'labels'             => array(
				'name' => esc_html__('Flipbook Categories', 'real3d-flipbook-lite'),
				'singular_name' => esc_html__('Flipbook Category', 'real3d-flipbook-lite'),
				'search_items' =>  esc_html__('Search Categories', 'real3d-flipbook-lite'),
				'all_items' => esc_html__('All Categories', 'real3d-flipbook-lite'),
				'edit_item' => esc_html__('Edit Categories', 'real3d-flipbook-lite'),
				'update_item' => esc_html__('Update Category', 'real3d-flipbook-lite'),
				'add_new_item' => esc_html__('Add New Category', 'real3d-flipbook-lite'),
				'new_item_name' => esc_html__('New Category', 'real3d-flipbook-lite'),
				'menu_name' => esc_html__('Categories', 'real3d-flipbook-lite')
			),
			'hierarchical'      => true,
			'public'            => true,
			'show_ui'           => true,
			'show_admin_column' => true,
			'show_in_nav_menus' => true,
			'rewrite'           => array('slug' => 'r3d_category'),
		));

		register_taxonomy('r3d_author', 'r3d', array(
			'labels'             => array(
				'name' => esc_html__('Flipbook Authors', 'real3d-flipbook-lite'),
				'singular_name' => esc_html__('Flipbook Author', 'real3d-flipbook-lite'),
				'search_items' =>  esc_html__('Search Authors', 'real3d-flipbook-lite'),
				'all_items' => esc_html__('All Authors', 'real3d-flipbook-lite'),
				'edit_item' => esc_html__('Edit Author', 'real3d-flipbook-lite'),
				'update_item' => esc_html__('Update Author', 'real3d-flipbook-lite'),
				'add_new_item' => esc_html__('Add New Author', 'real3d-flipbook-lite'),
				'new_item_name' => esc_html__('New Author', 'real3d-flipbook-lite'),
				'menu_name' => esc_html__('Authors', 'real3d-flipbook-lite')
			),
			'hierarchical'      => true,
			'public'            => true,
			'show_ui'           => true,
			'show_admin_column' => true,
			'show_in_nav_menus' => true,
			'rewrite'           => array('slug' => 'r3d_author'),
			'parent_item'                => null,
			'parent_item_colon'          => null
		));


		if (is_admin()) {
			$this->init_admin();
		}
	}

	public function init_admin()
	{
		add_filter('manage_r3d_posts_columns', array($this, 'r3d_columns'));
		add_action('manage_r3d_posts_custom_column', array($this, 'r3d_columns_content'), 10, 2);

		add_filter('manage_edit-r3d_category_columns', array($this, 'r3d_cat_columns'));
		add_filter('manage_r3d_category_custom_column', array($this, 'r3d_cat_columns_content'), 10, 3);

		add_filter('post_row_actions', array($this, 'duplicate_post_link'), 10, 2);

		add_action('restrict_manage_posts', array($this, 'add_category_filter_dropdown'));
		add_filter('parse_query', array($this, 'filter_posts_by_category'));

		add_action('admin_action_r3d_duplicate_post', array($this, 'duplicate_post'));


		add_action('before_delete_post', array($this, 'deleted_post'));

		if (!get_option('r3d_posts_generated')) {

			$real3dflipbooks_ids = get_option('real3dflipbooks_ids');
			if (is_array($real3dflipbooks_ids)) {
				foreach ($real3dflipbooks_ids as $real3dflipbooks_id) {
					$book = get_option('real3dflipbook_' . $real3dflipbooks_id);
					if ($book && (!isset($book['post_id']) || !get_post_status($book['post_id']))) {

						$post_status = isset($book['post_status']) ? $book['post_status'] : 'publish';

						$args = [
							'post_title'    => $book["name"],
							'post_type'     => 'r3d',
							'post_status'   => 'publish',
							'meta_input'    => [
								'flipbook_id' => $real3dflipbooks_id,
							],
						];

						if (isset($book['date'])) {
							$args['post_date'] = $book['date'];
						}

						$postId = wp_insert_post($args);

						$book["post_id"] = $postId;
						update_option('real3dflipbook_' . $real3dflipbooks_id, $book);
					}
				}
			}
		}

		update_option('r3d_posts_generated', true);
	}

	public function deleted_post($post_id)
	{
		$post = get_post($post_id);
		$current_id = absint(get_post_meta($post_id, 'flipbook_id', true));

		if ($current_id) {

			$r3d_owner = get_option('real3dflipbook_' . $current_id);
			if (is_array($r3d_owner) && !empty($r3d_owner['post_id']) && (int) $r3d_owner['post_id'] !== (int) $post_id && get_post_status($r3d_owner['post_id'])) {
				return;
			}

			$real3dflipbooks_ids = get_option('real3dflipbooks_ids');
			delete_option('real3dflipbook_' . (string)$current_id);
			$real3dflipbooks_ids = array_diff($real3dflipbooks_ids, array($current_id));
			update_option('real3dflipbooks_ids', $real3dflipbooks_ids);
		}
	}

	public function custom_actions($actions)
	{
		return $actions;
	}

	public function duplicate_post()
	{
		global $wpdb;
		if (!(isset($_GET['post']) || isset($_POST['post'])  || (isset($_REQUEST['action']) && 'r3d_duplicate_post_as_draft' == $_REQUEST['action']))) {
			wp_die('No post to duplicate has been supplied!');
		}

		if (!isset($_GET['duplicate_nonce'])) {
			return;
		}

		$duplicate_nonce = sanitize_text_field(wp_unslash($_GET['duplicate_nonce']));

		if (!wp_verify_nonce($duplicate_nonce, basename(__FILE__))) {
			return;
		}

		$post_id = (isset($_GET['post']) ? absint($_GET['post']) : absint($_POST['post']));

		if (!current_user_can('edit_post', $post_id)) {
			wp_die(esc_html__('Sorry, you are not allowed to duplicate this item.', 'real3d-flipbook-lite'));
		}

		$post = get_post($post_id);

		$current_user = wp_get_current_user();
		$new_post_author = $current_user->ID;

		if (isset($post) && $post != null) {

			$current_id = absint(get_post_meta($post_id, 'flipbook_id', true));

			$current = get_option('real3dflipbook_' . $current_id);

			$real3dflipbooks_ids = get_option('real3dflipbooks_ids');
			if (!empty($real3dflipbooks_ids)) {
				$real3dflipbooks_ids = array_map('intval', $real3dflipbooks_ids);
				$new_id = max($real3dflipbooks_ids) + 1;
			}

			$new = $current;
			$new["id"] = $new_id;
			$new["name"] = $current["name"] . " (copy)";
			$new["date"] = current_time('mysql');
			if (isset($new['bookId'])) {
				$new['bookId'] = (string) $new_id;
			}

			array_push($real3dflipbooks_ids, $new_id);
			update_option('real3dflipbooks_ids', $real3dflipbooks_ids);

			$args = array(
				'post_title' => $post->post_title . ' (copy)',
				'post_type' => 'r3d',
				'post_status'   => 'publish',
				'meta_input' => array(
					'flipbook_id' => $new_id
				)
			);

			$new_post_id = wp_insert_post($args);

			//save post id to book
			$new["post_id"] = $new_post_id;
			update_option('real3dflipbook_' . (string)$new_id, $new);

			$taxonomies = get_object_taxonomies($post->post_type); // returns array of taxonomy names for post type, ex array("category", "post_tag");
			foreach ($taxonomies as $taxonomy) {
				$post_terms = wp_get_object_terms($post_id, $taxonomy, array('fields' => 'slugs'));
				wp_set_object_terms($new_post_id, $post_terms, $taxonomy, false);
			}


			wp_safe_redirect(admin_url('edit.php?post_type=r3d'));
			exit;
		} else {
			wp_die('Post creation failed, could not find original post: ' . esc_html($post_id));
		}
	}

	public function duplicate_post_link($actions, $post)
	{
		
		if (isset(get_current_screen()->post_type) && 'r3d' == get_current_screen()->post_type) {
			$actions['r3d_stats'] = '<a href="' . esc_url('https://real3dflipbook.com/lite-vs-pro/?utm_source=wp-lite&utm_medium=plugin&utm_campaign=upgrade&utm_content=stats') . '" target="_blank">' . esc_html__('Stats', 'real3d-flipbook-lite') . ' (PRO)</a>';
		}
		
		return $actions;
	}



	public function r3d_columns()
	{

		$columns = array(
			'cb'        => '<input type="checkbox" />',
			'cover' => esc_html__('Cover', 'real3d-flipbook-lite'),
			'title'     => esc_html__('Title', 'real3d-flipbook-lite'),
			'shortcode' => esc_html__('Shortcode', 'real3d-flipbook-lite'),
			'views'     => esc_html__('Views (30 days)', 'real3d-flipbook-lite'),
			'date'      => esc_html__('Date', 'real3d-flipbook-lite'),
			'author'      => esc_html__('Author', 'real3d-flipbook-lite')
		);

		$global = get_option('real3dflipbook_global');
		if (is_array($global) && isset($global['collectStats']) && 'false' === $global['collectStats']) {
			unset($columns['views']);
		}

		return $columns;
	}

	public function r3d_cat_columns($defaults)
	{
		$defaults['shortcode'] = 'Shortcode';
		return $defaults;
	}

	public function r3d_columns_content($column_name, $post_id)
	{

		$post_id = absint($post_id);

		$id = get_post_meta($post_id, 'flipbook_id', true);

		switch ($column_name) {
			case 'shortcode':
				echo '<code>[real3dflipbook id="' . esc_attr($id) . '"]</code>  <div id="' . esc_attr($id) . '" class="button-secondary copy-shortcode">Copy</div>';
				break;

			case 'views':
				echo esc_html(number_format_i18n(r3d_stats_views($id)));
				break;

			case 'cover':
				$book = get_option('real3dflipbook_' . $id);
				$thumb = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
				if (isset($book['lightboxThumbnailUrl']))
					$thumb = $book['lightboxThumbnailUrl'];
				echo '<div class="thumb" style=";background-image:url(' . esc_url($thumb) . ');"><a href="#" class="edit" name="' . esc_attr($id) . '"></a></div>';
				break;
		}
	}

	public function r3d_cat_columns_content($c, $column_name, $term_id = "")
	{

		return '<code>[real3dflipbook category="' . get_term($term_id, 'r3d_category')->slug . '"]</code>   <div id="' . get_term($term_id, 'r3d_category')->slug . '" class="button-secondary copy-shortcode">Copy</div>';
	}

	public function add_category_filter_dropdown()
	{
		global $typenow;

		if ($typenow == 'r3d') {
			$taxonomy = 'r3d_category';
			$taxonomy_obj = get_taxonomy($taxonomy);
			$taxonomy_name = $taxonomy_obj->labels->name;

			$selected = isset($_GET[$taxonomy]) ? intval($_GET[$taxonomy]) : '';

			wp_dropdown_categories(array(
				'show_option_all' => esc_html__('All Categories', 'real3d-flipbook-lite'),
				'taxonomy'        => $taxonomy,
				'name'            => $taxonomy,
				'orderby'         => 'name',
				'selected'        => $selected,
				'hierarchical'    => true,
				'show_count'      => true,
				'hide_empty'      => false,
			));
		}
	}

	public function filter_posts_by_category($query)
	{
		if (!is_admin() || !$query->is_main_query()) {
			return;
		}

		global $pagenow;

		$post_type = isset($_GET['post_type']) ? sanitize_text_field($_GET['post_type']) : '';
		$taxonomy = 'r3d_category';

		if ($pagenow === 'edit.php' && $post_type === 'r3d' && !empty($_GET[$taxonomy])) {
			$term_id = absint($_GET[$taxonomy]);
			$term = get_term($term_id, $taxonomy);

			if ($term && !is_wp_error($term)) {
				$query->query_vars[$taxonomy] = esc_attr($term->slug);
			}
		}
	}


	public static function get_instance()
	{

		if (!isset(self::$instance) && !(self::$instance instanceof R3D_Post_Type)) {
			self::$instance = new R3D_Post_Type();
		}

		return self::$instance;
	}
}

$r3d_post_type = R3D_Post_Type::get_instance();
